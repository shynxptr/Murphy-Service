import { Router } from 'express';
import { EmbedBuilder } from 'discord.js';
import { requireAuth, requireRole, type AuthenticatedRequest } from '../auth.js';
import { discordClient, sendMessageToDiscord } from '../bot.js';
import {
  addMessage,
  addStaffNote,
  createStaffMeeting,
  createWarning,
  deleteStaffMeeting,
  deleteStaffNote,
  dismissStaffAlert,
  getAggregatedStaffStats,
  getConversationById,
  getStaffAlertById,
  getStaffDailyHistory,
  getStaffProfile,
  getStaffTrackerSettings,
  getTodayStaffChecklist,
  incrementStaffAppreciation,
  listActiveStaffAlerts,
  listStaffActivityLogs,
  listStaffMeetingAttendance,
  listStaffMeetings,
  listStaffNotes,
  logAudit,
  markStaffAlertWarned,
  markStaffWarned,
  saveStaffTrackerSettings,
  setStaffLeaveStatus,
  updateMeetingAttendanceStatus,
  upsertConversation,
} from '../db.js';
import { emitNewMessage } from '../realtime.js';
import {
  getWibDateString,
  getWibStartOfMonthDateString,
  getWibStartOfWeekDateString,
  listGuildRolesAndChannels,
  runGhostingCheck,
  snapshotVoiceMeetingAttendees,
  syncSeasonalStaffFromGuild,
} from '../staffTracker.js';
import type { StaffTrackerSettings } from '../types.js';

export const staffTrackerRouter = Router();
// Secret Owner Panel: strictly restricted to superadmin (ketua)
staffTrackerRouter.use(requireAuth, requireRole('superadmin'));

function resolveSinceDate(range: string | undefined): string | null {
  if (range === 'month') return getWibStartOfMonthDateString();
  if (range === 'all') return null;
  return getWibStartOfWeekDateString(); // default: current week (Mon-Sun WIB)
}

staffTrackerRouter.get('/dashboard', async (req, res) => {
  const range = req.query.range ? String(req.query.range) : 'week';
  const since = resolveSinceDate(range);
  const staff = getAggregatedStaffStats(since);
  const alerts = listActiveStaffAlerts();
  const settings = getStaffTrackerSettings();
  const guildMeta = await listGuildRolesAndChannels(discordClient);

  res.json({
    range,
    since,
    staff,
    alerts,
    settings,
    ...guildMeta,
  });
});

staffTrackerRouter.get('/logs', (req, res) => {
  const userId = req.query.userId ? String(req.query.userId) : 'all';
  const type = req.query.type ? String(req.query.type) : 'all';
  const dateWib = getWibDateString();
  const checklist = getTodayStaffChecklist(dateWib);
  const logs = listStaffActivityLogs({ userId, type, limit: 150 });
  res.json({ dateWib, checklist, logs });
});

staffTrackerRouter.get('/staff/:userId', (req, res) => {
  const userId = String(req.params.userId || '').trim();
  const profile = getStaffProfile(userId);
  if (!profile) {
    res.status(404).json({ error: 'Data staff tidak ditemukan.' });
    return;
  }
  const history = getStaffDailyHistory(userId, 30);
  const notes = listStaffNotes(userId);
  res.json({ profile, history, notes });
});

// ---- Private Owner Evaluation Notes (Rapor Staff) ----
staffTrackerRouter.post('/staff/:userId/notes', (req: AuthenticatedRequest, res) => {
  const userId = String(req.params.userId || '').trim();
  const note = String(req.body.note || '').trim();
  if (!note) {
    res.status(400).json({ error: 'Isi catatan tidak boleh kosong.' });
    return;
  }
  const saved = addStaffNote(userId, note, req.user!.name);
  res.status(201).json({ note: saved });
});

staffTrackerRouter.delete('/notes/:noteId', (req, res) => {
  deleteStaffNote(Number(req.params.noteId));
  res.json({ ok: true });
});

// ---- Voice Meeting Attendance ----
staffTrackerRouter.get('/meetings', (_req, res) => {
  res.json({ meetings: listStaffMeetings() });
});

staffTrackerRouter.post('/meetings', async (req: AuthenticatedRequest, res) => {
  const { title, voice_channel_id } = req.body as {
    title?: string;
    voice_channel_id?: string;
  };
  if (!title?.trim() || !voice_channel_id?.trim()) {
    res.status(400).json({ error: 'Judul rapat dan Voice Channel wajib diisi.' });
    return;
  }
  try {
    const snap = await snapshotVoiceMeetingAttendees(discordClient, voice_channel_id.trim());
    const meeting = createStaffMeeting({
      title: title.trim(),
      voice_channel_id: voice_channel_id.trim(),
      voice_channel_name: snap.channelName,
      date_wib: getWibDateString(),
      created_by: req.user!.name,
      attendees: snap.attendees,
    });
    logAudit({
      admin_username: req.user!.username,
      admin_name: req.user!.name,
      admin_role: req.user!.role,
      action: 'staff_meeting_attendance',
      target: meeting.title,
      details: `VC: ${meeting.voice_channel_name} (Hadir: ${meeting.hadir_count}, Izin: ${meeting.izin_count}, Alpha: ${meeting.alpha_count})`,
    });
    res.status(201).json({ meeting, attendance: listStaffMeetingAttendance(meeting.id) });
  } catch (err: unknown) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Gagal mengambil absensi Voice Channel.',
    });
  }
});

staffTrackerRouter.get('/meetings/:id', (req, res) => {
  const id = Number(req.params.id);
  res.json({ attendance: listStaffMeetingAttendance(id) });
});

staffTrackerRouter.patch('/meetings/attendance/:attId', (req, res) => {
  const attId = Number(req.params.attId);
  const status = req.body.status as 'hadir' | 'izin' | 'alpha';
  if (status !== 'hadir' && status !== 'izin' && status !== 'alpha') {
    res.status(400).json({ error: 'Status tidak valid.' });
    return;
  }
  updateMeetingAttendanceStatus(attId, status);
  res.json({ ok: true });
});

staffTrackerRouter.delete('/meetings/:id', (req, res) => {
  deleteStaffMeeting(Number(req.params.id));
  res.json({ ok: true });
});

staffTrackerRouter.get('/meetings/:id/export/csv', (req, res) => {
  const id = Number(req.params.id);
  const rows = listStaffMeetingAttendance(id);
  const header = 'DiscordID,Username,DisplayName,Division,Status';
  const lines = rows.map((r) =>
    [
      r.discord_user_id,
      `"${r.username.replace(/"/g, '""')}"`,
      `"${r.display_name.replace(/"/g, '""')}"`,
      `"${r.division.replace(/"/g, '""')}"`,
      r.status.toUpperCase(),
    ].join(',')
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="absensi-rapat-${id}.csv"`);
  res.send([header, ...lines].join('\n'));
});

staffTrackerRouter.put('/settings', (req: AuthenticatedRequest, res) => {
  const body = req.body as Partial<StaffTrackerSettings>;
  const settings = saveStaffTrackerSettings(body);
  logAudit({
    admin_username: req.user!.username,
    admin_name: req.user!.name,
    admin_role: req.user!.role,
    action: 'settings_update',
    target: 'Silent Staff Tracker',
    details: `Aktif: ${settings.enabled}, Target: ${settings.weeklyTargetDays} hari/minggu`,
  });
  res.json({ settings });
});

staffTrackerRouter.post('/sync', async (_req, res) => {
  const synced = await syncSeasonalStaffFromGuild(discordClient);
  res.json({ synced });
});

staffTrackerRouter.post('/run-check', (_req, res) => {
  const result = runGhostingCheck();
  res.json({ result, alerts: listActiveStaffAlerts() });
});

staffTrackerRouter.patch('/staff/:userId/leave', (req: AuthenticatedRequest, res) => {
  const userId = String(req.params.userId || '').trim();
  const { is_on_leave, leave_note = '' } = req.body as {
    is_on_leave?: boolean;
    leave_note?: string;
  };
  const updated = setStaffLeaveStatus(userId, Boolean(is_on_leave), String(leave_note || ''));
  if (!updated) {
    res.status(404).json({ error: 'Staff tidak ditemukan.' });
    return;
  }
  logAudit({
    admin_username: req.user!.username,
    admin_name: req.user!.name,
    admin_role: req.user!.role,
    action: 'staff_leave_toggle',
    target: updated.display_name || updated.username,
    details: `${updated.is_on_leave ? 'Set Izin/LOA' : 'Aktifkan kembali'}${updated.leave_note ? `: ${updated.leave_note}` : ''}`,
  });
  res.json({ profile: updated });
});

// 1-Click Send Inactivity Warning DM to a Ghosting Staff
staffTrackerRouter.post('/alerts/:alertId/warn', async (req: AuthenticatedRequest, res) => {
  const alertId = Number(req.params.alertId);
  const alert = getStaffAlertById(alertId);
  if (!alert) {
    res.status(404).json({ error: 'Alert tidak ditemukan.' });
    return;
  }

  const customMessage = req.body.message ? String(req.body.message).trim() : '';
  const defaultMsg =
    alert.alert_level === 'red'
      ? `Halo ${alert.display_name || alert.username}, kami dari Tim Pengurus ingin mengonfirmasi keaktifan kamu sebagai Seasonal Staff. Tercatat kamu sudah pasif selama **${alert.inactive_days} hari** tanpa keterangan izin.\n\nMohon segera berikan konfirmasi atau kabar jika sedang berhalangan agar tidak masuk evaluasi demote. Terima kasih!`
      : `Halo ${alert.display_name || alert.username}! Sekadar pengingat ramah terkait keaktifan Seasonal Staff (target 4–5 hari/minggu). Tercatat kamu belum aktif selama **${alert.inactive_days} hari** terakhir.\n\nJika sedang sibuk atau perlu izin (LOA), silakan balas pesan ini untuk mengabari ya!`;

  const finalMsg = customMessage || defaultMsg;

  const conv = upsertConversation({
    discordUserId: alert.discord_user_id,
    discordUsername: alert.username || alert.display_name,
    type: 'member',
    category: 'warning',
  });

  const embed = new EmbedBuilder()
    .setTitle(
      alert.alert_level === 'red'
        ? '🔴 Peringatan Evaluasi Keaktifan Staff'
        : '🟡 Pengingat Keaktifan Seasonal Staff'
    )
    .setColor(alert.alert_level === 'red' ? 0xef4444 : 0xf59e0b)
    .setDescription(finalMsg)
    .setFooter({ text: 'Pesan resmi otomatis • Pengurus Server' })
    .setTimestamp();

  let dmSent = false;
  let dmError: string | null = null;
  try {
    const sent = await sendMessageToDiscord({
      conversation: conv,
      content: '',
      embed,
    });
    dmSent = true;
    const msg = addMessage({
      conversationId: conv.id,
      senderType: 'admin',
      senderName: req.user!.name,
      adminUsername: req.user!.username,
      content: `[🕵️ STAFF INACTIVITY WARNING • ${alert.inactive_days} hari pasif]\n${finalMsg}`,
      discordMessageId: sent.discordMessageId,
      deliveryChannel: sent.deliveryChannel,
    });
    emitNewMessage(getConversationById(conv.id) || conv, msg);
  } catch (err: unknown) {
    dmError = err instanceof Error ? err.message : 'Gagal mengirim DM';
  }

  createWarning({
    target_discord_id: alert.discord_user_id,
    target_username: alert.username || alert.display_name,
    target_type: 'member',
    level: alert.alert_level === 'red' ? 2 : 1,
    reason: `Staff pasif ${alert.inactive_days} hari tanpa izin (Silent Staff Tracker)`,
    issued_by: req.user!.name,
  });

  markStaffAlertWarned(alertId);
  markStaffWarned(alert.discord_user_id);

  logAudit({
    admin_username: req.user!.username,
    admin_name: req.user!.name,
    admin_role: req.user!.role,
    action: 'staff_inactivity_warn',
    target: alert.display_name || alert.username,
    details: `Pasif ${alert.inactive_days} hari (Level: ${alert.alert_level}, DM: ${dmSent})`,
  });

  res.json({ ok: true, dmSent, dmError });
});

staffTrackerRouter.post('/alerts/:alertId/dismiss', (req, res) => {
  dismissStaffAlert(Number(req.params.alertId));
  res.json({ ok: true });
});

// 1-Click Appreciation or Warning DM from Weekly/Monthly Recap
staffTrackerRouter.post('/staff/:userId/feedback', async (req: AuthenticatedRequest, res) => {
  const userId = String(req.params.userId || '').trim();
  const { type, message } = req.body as {
    type?: 'appreciation' | 'warning';
    message?: string;
  };
  if ((type !== 'appreciation' && type !== 'warning') || !message?.trim()) {
    res.status(400).json({ error: 'Tipe feedback dan isi pesan wajib diisi.' });
    return;
  }

  const profile = getStaffProfile(userId);
  const displayName = profile?.display_name || profile?.username || userId;
  const username = profile?.username || userId;

  const conv = upsertConversation({
    discordUserId: userId,
    discordUsername: username,
    type: 'member',
    category: type === 'appreciation' ? 'reward' : 'warning',
  });

  const embed = new EmbedBuilder()
    .setTitle(
      type === 'appreciation'
        ? '🌟 Apresiasi Kinerja Staff — Terima Kasih!'
        : '⚠️ Evaluasi & Teguran Keaktifan Staff'
    )
    .setColor(type === 'appreciation' ? 0x10b981 : 0xf59e0b)
    .setDescription(message.trim())
    .setFooter({ text: 'Pesan resmi • Pengurus Server' })
    .setTimestamp();

  let dmSent = false;
  let dmError: string | null = null;
  try {
    const sent = await sendMessageToDiscord({
      conversation: conv,
      content: '',
      embed,
    });
    dmSent = true;
    const savedMsg = addMessage({
      conversationId: conv.id,
      senderType: 'admin',
      senderName: req.user!.name,
      adminUsername: req.user!.username,
      content: `[${type === 'appreciation' ? '🌟 APRESIASI STAFF' : '⚠️ TEGURAN STAFF'}]\n${message.trim()}`,
      discordMessageId: sent.discordMessageId,
      deliveryChannel: sent.deliveryChannel,
    });
    emitNewMessage(getConversationById(conv.id) || conv, savedMsg);
  } catch (err: unknown) {
    dmError = err instanceof Error ? err.message : 'Gagal mengirim DM';
  }

  if (type === 'appreciation') {
    incrementStaffAppreciation(userId);
  } else {
    createWarning({
      target_discord_id: userId,
      target_username: username,
      target_type: 'member',
      level: 1,
      reason: `Teguran evaluasi rekap staff: ${message.trim().slice(0, 150)}`,
      issued_by: req.user!.name,
    });
    markStaffWarned(userId);
  }

  logAudit({
    admin_username: req.user!.username,
    admin_name: req.user!.name,
    admin_role: req.user!.role,
    action: type === 'appreciation' ? 'staff_appreciation' : 'staff_warning',
    target: displayName,
    details: `DM: ${dmSent ? 'Terkirim' : 'Gagal'} — ${message.trim().slice(0, 100)}`,
  });

  res.json({ ok: true, dmSent, dmError });
});

staffTrackerRouter.get('/export/csv', (req, res) => {
  const range = req.query.range ? String(req.query.range) : 'week';
  const since = resolveSinceDate(range);
  const rows = getAggregatedStaffStats(since);
  const header =
    'DiscordID,Username,DisplayName,Division,OnLeave,InactiveDays,ActiveDays,GeneralChat,VoiceMinutes,PRGreets,PRRevivals,ModTimeouts,ModKicks,ModBans,ModLogs,DivisionTasks';
  const lines = rows.map((r) =>
    [
      r.discord_user_id,
      `"${r.username.replace(/"/g, '""')}"`,
      `"${r.display_name.replace(/"/g, '""')}"`,
      `"${r.division.replace(/"/g, '""')}"`,
      r.is_on_leave ? 'Izin' : 'Aktif',
      r.inactive_days,
      r.active_days,
      r.general_messages,
      r.voice_minutes,
      r.pr_new_member_greets,
      r.pr_revivals,
      r.mod_timeouts,
      r.mod_kicks,
      r.mod_bans,
      r.mod_logs,
      r.division_tasks,
    ].join(',')
  );
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="murphy-staff-tracker-${range}.csv"`);
  res.send([header, ...lines].join('\n'));
});

