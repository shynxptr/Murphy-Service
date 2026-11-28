import { useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  MessageSquare,
  Plus,
  RefreshCw,
  Save,
  Send,
  Settings,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch } from '../api';
import type {
  StaffActivityLog,
  StaffActivityType,
  StaffAggregatedRow,
  StaffAlert,
  StaffDailyStat,
  StaffMeeting,
  StaffMeetingAttendance,
  StaffOwnerNote,
  StaffTrackerSettings,
  TodayStaffChecklistRow,
} from '../types';

function computeKpi(
  row: StaffAggregatedRow,
  effectiveTargetDays: number,
  dailyChatTarget: number
): { score: number; grade: 'S' | 'A' | 'B' | 'C' | 'D'; badge: string } {
  const daysPts = Math.min(40, (row.active_days / Math.max(1, effectiveTargetDays)) * 40);
  const chatPts = Math.min(
    30,
    (row.general_messages / Math.max(1, effectiveTargetDays * dailyChatTarget)) * 30
  );
  const voicePts = Math.min(15, (row.voice_minutes / Math.max(1, effectiveTargetDays * 30)) * 15);
  const taskTotal =
    row.pr_new_member_greets +
    row.pr_revivals * 3 +
    row.mod_timeouts +
    row.mod_kicks +
    row.mod_bans +
    row.mod_logs +
    row.division_tasks * 2;
  const taskPts = Math.min(15, (taskTotal / Math.max(1, effectiveTargetDays * 2)) * 15);

  const score = Math.round(daysPts + chatPts + voicePts + taskPts);
  if (score >= 90) return { score, grade: 'S', badge: 'bg-amber-400/25 text-amber-300 border-amber-400/40' };
  if (score >= 75) return { score, grade: 'A', badge: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40' };
  if (score >= 60) return { score, grade: 'B', badge: 'bg-sky-500/20 text-sky-300 border-sky-500/40' };
  if (score >= 40) return { score, grade: 'C', badge: 'bg-orange-500/20 text-orange-300 border-orange-500/40' };
  return { score, grade: 'D', badge: 'bg-red-500/20 text-red-300 border-red-500/40' };
}

const ACTIVITY_META: Record<StaffActivityType, { label: string; color: string }> = {
  general_chat: { label: '💬 General Chat', color: 'bg-indigo-500/20 text-indigo-300' },
  pr_greet: { label: '👋 Sapa Member Baru', color: 'bg-emerald-500/20 text-emerald-300' },
  pr_revival: { label: '🔥 PR Revival', color: 'bg-amber-500/20 text-amber-300' },
  mod_action: { label: '🛡️ Mod Action', color: 'bg-red-500/20 text-red-300' },
  division_task: { label: '📋 Tugas Divisi', color: 'bg-sky-500/20 text-sky-300' },
};

interface Props {
  onOpenChat: (discordUserId: string, username: string) => void;
}

function formatVoice(mins: number): string {
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}j ${m}m`;
}

export function StaffTrackerView({ onOpenChat }: Props) {
  const [tab, setTab] = useState<'overview' | 'logs' | 'meetings' | 'settings'>('overview');
  const [range, setRange] = useState<'week' | 'month' | 'all'>('week');
  const [staff, setStaff] = useState<StaffAggregatedRow[]>([]);
  const [alerts, setAlerts] = useState<StaffAlert[]>([]);
  const [settings, setSettings] = useState<StaffTrackerSettings | null>(null);
  const [roles, setRoles] = useState<Array<{ id: string; name: string; color: string }>>([]);
  const [channels, setChannels] = useState<
    Array<{ id: string; name: string; parentName: string | null }>
  >([]);
  const [categories, setCategories] = useState<Array<{ id: string; name: string }>>([]);
  const [voiceChannels, setVoiceChannels] = useState<
    Array<{ id: string; name: string; memberCount: number }>
  >([]);

  // Meetings (Absensi Rapat)
  const [meetings, setMeetings] = useState<StaffMeeting[]>([]);
  const [selectedMeeting, setSelectedMeeting] = useState<StaffMeeting | null>(null);
  const [meetingAttendance, setMeetingAttendance] = useState<StaffMeetingAttendance[]>([]);
  const [newMeetingTitle, setNewMeetingTitle] = useState('');
  const [newMeetingVcId, setNewMeetingVcId] = useState('');
  const [creatingMeeting, setCreatingMeeting] = useState(false);

  // Today Checklist & Live Activity Logs
  const [todayDateWib, setTodayDateWib] = useState('');
  const [todayChecklist, setTodayChecklist] = useState<TodayStaffChecklistRow[]>([]);
  const [activityLogs, setActivityLogs] = useState<StaffActivityLog[]>([]);
  const [logUserFilter, setLogUserFilter] = useState('all');
  const [logTypeFilter, setLogTypeFilter] = useState('all');

  const [syncing, setSyncing] = useState(false);
  const [checking, setChecking] = useState(false);
  const [warningAlertId, setWarningAlertId] = useState<number | null>(null);
  const [bannerMsg, setBannerMsg] = useState('');

  // Staff Detail Modal (30-day daily history + Private Owner Notes)
  const [detailStaff, setDetailStaff] = useState<StaffAggregatedRow | null>(null);
  const [detailHistory, setDetailHistory] = useState<StaffDailyStat[]>([]);
  const [detailNotes, setDetailNotes] = useState<StaffOwnerNote[]>([]);
  const [newNoteText, setNewNoteText] = useState('');

  // Leave / Izin Modal
  const [leaveTarget, setLeaveTarget] = useState<StaffAggregatedRow | null>(null);
  const [leaveNote, setLeaveNote] = useState('');

  // Quick Appreciation / Warning Modal
  const [feedbackTarget, setFeedbackTarget] = useState<{
    staff: StaffAggregatedRow;
    type: 'appreciation' | 'warning';
  } | null>(null);
  const [feedbackMsg, setFeedbackMsg] = useState('');
  const [feedbackSending, setFeedbackSending] = useState(false);

  async function loadDashboard() {
    const res = await apiFetch<{
      staff: StaffAggregatedRow[];
      alerts: StaffAlert[];
      settings: StaffTrackerSettings;
      roles: Array<{ id: string; name: string; color: string }>;
      channels: Array<{ id: string; name: string; parentName: string | null }>;
      categories: Array<{ id: string; name: string }>;
      voiceChannels: Array<{ id: string; name: string; memberCount: number }>;
    }>(`/api/staff-tracker/dashboard?range=${range}`);
    setStaff(res.staff);
    setAlerts(res.alerts);
    setSettings(res.settings);
    setRoles(res.roles);
    setChannels(res.channels);
    setCategories(res.categories);
    setVoiceChannels(res.voiceChannels || []);
    if (!newMeetingVcId && res.voiceChannels?.length > 0) {
      setNewMeetingVcId(res.voiceChannels[0].id);
    }
  }

  async function loadMeetings() {
    const res = await apiFetch<{ meetings: StaffMeeting[] }>('/api/staff-tracker/meetings');
    setMeetings(res.meetings);
  }

  async function loadMeetingAttendance(m: StaffMeeting) {
    setSelectedMeeting(m);
    const res = await apiFetch<{ attendance: StaffMeetingAttendance[] }>(
      `/api/staff-tracker/meetings/${m.id}`
    );
    setMeetingAttendance(res.attendance);
  }

  async function handleSnapshotMeeting(e: FormEvent) {
    e.preventDefault();
    if (!newMeetingTitle.trim() || !newMeetingVcId) return;
    setCreatingMeeting(true);
    try {
      const res = await apiFetch<{
        meeting: StaffMeeting;
        attendance: StaffMeetingAttendance[];
      }>('/api/staff-tracker/meetings', {
        method: 'POST',
        body: JSON.stringify({
          title: newMeetingTitle.trim(),
          voice_channel_id: newMeetingVcId,
        }),
      });
      setNewMeetingTitle('');
      setSelectedMeeting(res.meeting);
      setMeetingAttendance(res.attendance);
      setBannerMsg(
        `✅ Absensi rapat "${res.meeting.title}" terekam! Hadir: ${res.meeting.hadir_count}, Izin: ${res.meeting.izin_count}, Alpha: ${res.meeting.alpha_count}`
      );
      setTimeout(() => setBannerMsg(''), 4500);
      await loadMeetings();
    } finally {
      setCreatingMeeting(false);
    }
  }

  async function handleChangeAttendance(attId: number, status: 'hadir' | 'izin' | 'alpha') {
    await apiFetch(`/api/staff-tracker/meetings/attendance/${attId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    });
    if (selectedMeeting) {
      await loadMeetingAttendance(selectedMeeting);
      await loadMeetings();
    }
  }

  async function handleDeleteMeeting(id: number) {
    if (!confirm('Hapus data absensi rapat ini?')) return;
    await apiFetch(`/api/staff-tracker/meetings/${id}`, { method: 'DELETE' });
    if (selectedMeeting?.id === id) setSelectedMeeting(null);
    await loadMeetings();
  }

  async function loadLogs() {
    const params = new URLSearchParams();
    if (logUserFilter !== 'all') params.set('userId', logUserFilter);
    if (logTypeFilter !== 'all') params.set('type', logTypeFilter);
    const res = await apiFetch<{
      dateWib: string;
      checklist: TodayStaffChecklistRow[];
      logs: StaffActivityLog[];
    }>(`/api/staff-tracker/logs?${params.toString()}`);
    setTodayDateWib(res.dateWib);
    setTodayChecklist(res.checklist);
    setActivityLogs(res.logs);
  }

  useEffect(() => {
    void loadDashboard();
  }, [range]);

  useEffect(() => {
    if (tab === 'logs') {
      void loadLogs();
    } else if (tab === 'meetings') {
      void loadMeetings();
    }
  }, [tab, logUserFilter, logTypeFilter]);

  async function handleSync() {
    setSyncing(true);
    try {
      const res = await apiFetch<{ synced: number }>('/api/staff-tracker/sync', { method: 'POST' });
      setBannerMsg(`Berhasil sinkronisasi ${res.synced} anggota Seasonal Staff dari server Discord!`);
      setTimeout(() => setBannerMsg(''), 3500);
      await loadDashboard();
    } finally {
      setSyncing(false);
    }
  }

  async function handleRunCheck() {
    setChecking(true);
    try {
      const res = await apiFetch<{ result: { yellowCount: number; redCount: number } }>(
        '/api/staff-tracker/run-check',
        { method: 'POST' }
      );
      setBannerMsg(
        `Cek ghosting selesai: 🔴 ${res.result.redCount} siap demote, 🟡 ${res.result.yellowCount} perlu peringatan.`
      );
      setTimeout(() => setBannerMsg(''), 4000);
      await loadDashboard();
    } finally {
      setChecking(false);
    }
  }

  async function handleSendWarning(alert: StaffAlert) {
    if (
      !confirm(
        `Kirim DM peringatan keaktifan via Bot Humas ke ${alert.display_name || alert.username} (pasif ${alert.inactive_days} hari)?`
      )
    ) {
      return;
    }
    setWarningAlertId(alert.id);
    try {
      const res = await apiFetch<{ dmSent: boolean; dmError: string | null }>(
        `/api/staff-tracker/alerts/${alert.id}/warn`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      setBannerMsg(
        res.dmSent
          ? `✅ Peringatan resmi berhasil dikirim ke ${alert.display_name || alert.username}!`
          : `⚠️ Warning tercatat, tapi DM gagal (${res.dmError || 'DM tertutup'}).`
      );
      setTimeout(() => setBannerMsg(''), 4500);
      await loadDashboard();
    } finally {
      setWarningAlertId(null);
    }
  }

  async function handleDismissAlert(alertId: number) {
    await apiFetch(`/api/staff-tracker/alerts/${alertId}/dismiss`, { method: 'POST' });
    await loadDashboard();
  }

  async function openDetail(row: StaffAggregatedRow) {
    setDetailStaff(row);
    const res = await apiFetch<{ history: StaffDailyStat[]; notes: StaffOwnerNote[] }>(
      `/api/staff-tracker/staff/${row.discord_user_id}`
    );
    setDetailHistory(res.history);
    setDetailNotes(res.notes || []);
  }

  async function handleAddNote(e: FormEvent) {
    e.preventDefault();
    if (!detailStaff || !newNoteText.trim()) return;
    const res = await apiFetch<{ note: StaffOwnerNote }>(
      `/api/staff-tracker/staff/${detailStaff.discord_user_id}/notes`,
      {
        method: 'POST',
        body: JSON.stringify({ note: newNoteText.trim() }),
      }
    );
    setDetailNotes((prev) => [res.note, ...prev]);
    setNewNoteText('');
  }

  async function handleDeleteNote(noteId: number) {
    await apiFetch(`/api/staff-tracker/notes/${noteId}`, { method: 'DELETE' });
    setDetailNotes((prev) => prev.filter((n) => n.id !== noteId));
  }

  async function handleSaveLeave(e: FormEvent) {
    e.preventDefault();
    if (!leaveTarget) return;
    await apiFetch(`/api/staff-tracker/staff/${leaveTarget.discord_user_id}/leave`, {
      method: 'PATCH',
      body: JSON.stringify({
        is_on_leave: leaveTarget.is_on_leave === 0,
        leave_note: leaveTarget.is_on_leave === 0 ? leaveNote : '',
      }),
    });
    setLeaveTarget(null);
    setLeaveNote('');
    await loadDashboard();
  }

  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault();
    if (!settings) return;
    await apiFetch('/api/staff-tracker/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    });
    setBannerMsg('✅ Pengaturan Silent Staff Tracker berhasil disimpan!');
    setTimeout(() => setBannerMsg(''), 3500);
  }

  function toggleIdInList(list: string[], id: string): string[] {
    return list.includes(id) ? list.filter((x) => x !== id) : [...list, id];
  }

  const targetDays = settings?.weeklyTargetDays || 4;
  const effectiveTargetDays =
    range === 'month' ? targetDays * 4 : range === 'week' ? targetDays : targetDays;
  const dailyChatTarget = settings?.dailyChatTarget || 100;
  const completedTodayCount = todayChecklist.filter(
    (c) => c.general_messages >= dailyChatTarget
  ).length;

  // Weekly / Monthly Recap Summary Metrics
  const activeNonLeave = staff.filter((s) => s.is_on_leave === 0);
  const metTargetCount = activeNonLeave.filter((s) => s.active_days >= effectiveTargetDays).length;
  const missedTargetCount = activeNonLeave.length - metTargetCount;
  const totalGeneralChats = staff.reduce((acc, s) => acc + s.general_messages, 0);
  const totalVoiceMins = staff.reduce((acc, s) => acc + s.voice_minutes, 0);
  const topPerformer = [...staff].sort(
    (a, b) =>
      b.active_days * 100 +
      b.general_messages +
      b.voice_minutes * 2 +
      b.division_tasks * 30 -
      (a.active_days * 100 + a.general_messages + a.voice_minutes * 2 + a.division_tasks * 30)
  )[0];

  function openFeedbackModal(row: StaffAggregatedRow, type: 'appreciation' | 'warning') {
    const periodLabel = range === 'month' ? 'bulan ini' : range === 'week' ? 'minggu ini' : 'periode ini';
    const name = row.display_name || row.username;
    const defaultText =
      type === 'appreciation'
        ? `Halo ${name}! 🌟 Terima kasih banyak atas dedikasi dan keaktifanmu sebagai ${row.division} ${periodLabel}!\n\n📊 Rekap performamu:\n• Hari Aktif: ${row.active_days} hari\n• General Chat: ${row.general_messages} pesan\n• Voice (Anti-AFK): ${formatVoice(row.voice_minutes)}\n\nPertahankan terus semangatnya ya, kontribusimu sangat berarti untuk komunitas!`
        : `Halo ${name}, kami ingin menyampaikan pengingat evaluasi keaktifan ${periodLabel} (${row.division}).\n\n📊 Catatan sementara:\n• Hari Aktif: ${row.active_days} / ${effectiveTargetDays} hari\n• General Chat: ${row.general_messages} pesan\n• Voice: ${formatVoice(row.voice_minutes)}\n\nMohon tingkatkan kembali keaktifannya atau kabari pengurus jika sedang berhalangan/izin (LOA) ya. Terima kasih!`;

    setFeedbackTarget({ staff: row, type });
    setFeedbackMsg(defaultText);
  }

  async function handleSendFeedback(e: FormEvent) {
    e.preventDefault();
    if (!feedbackTarget || !feedbackMsg.trim()) return;
    setFeedbackSending(true);
    try {
      const res = await apiFetch<{ dmSent: boolean; dmError: string | null }>(
        `/api/staff-tracker/staff/${feedbackTarget.staff.discord_user_id}/feedback`,
        {
          method: 'POST',
          body: JSON.stringify({
            type: feedbackTarget.type,
            message: feedbackMsg,
          }),
        }
      );
      const label = feedbackTarget.type === 'appreciation' ? 'Apresiasi' : 'Teguran';
      setBannerMsg(
        res.dmSent
          ? `✅ Pesan ${label} berhasil dikirim ke ${feedbackTarget.staff.display_name || feedbackTarget.staff.username}!`
          : `⚠️ ${label} tercatat, tapi DM gagal (${res.dmError || 'DM tertutup'}).`
      );
      setTimeout(() => setBannerMsg(''), 4500);
      setFeedbackTarget(null);
      setFeedbackMsg('');
    } finally {
      setFeedbackSending(false);
    }
  }

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <Activity className="w-5 h-5 text-emerald-400" />
            Panel Rahasia Owner — Silent Staff Tracker
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            100% senyap di Discord • Hanya dapat diakses oleh akun <strong>Ketua (Super Admin)</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 bg-slate-900 border border-slate-800 p-1 rounded-lg text-xs">
          <button
            onClick={() => setTab('overview')}
            className={`px-3 py-1.5 rounded-md font-medium cursor-pointer ${
              tab === 'overview' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            Performa & Alert ({alerts.length})
          </button>
          <button
            onClick={() => setTab('logs')}
            className={`px-3 py-1.5 rounded-md font-medium cursor-pointer ${
              tab === 'logs' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            Log & Cek Hari Ini
          </button>
          <button
            onClick={() => setTab('meetings')}
            className={`px-3 py-1.5 rounded-md font-medium cursor-pointer ${
              tab === 'meetings' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            Absensi Rapat
          </button>
          <button
            onClick={() => setTab('settings')}
            className={`px-3 py-1.5 rounded-md font-medium flex items-center gap-1 cursor-pointer ${
              tab === 'settings' ? 'bg-indigo-600 text-white' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Settings className="w-3.5 h-3.5" /> Pengaturan
          </button>
        </div>
      </div>

      {bannerMsg && (
        <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300 flex items-center justify-between">
          <span>{bannerMsg}</span>
          <button onClick={() => setBannerMsg('')} className="cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {tab === 'overview' && (
        <>
          {/* Ghosting & Inactivity Alerts (Cron 20.00 WIB) */}
          {alerts.length > 0 && (
            <div className="space-y-2.5">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-amber-400" />
                Ghosting & Inactivity Alerts ({alerts.length})
              </h2>
              <div className="grid md:grid-cols-2 gap-3">
                {alerts.map((a) => {
                  const isRed = a.alert_level === 'red';
                  return (
                    <div
                      key={a.id}
                      className={`p-3.5 rounded-xl border flex flex-col justify-between gap-3 ${
                        isRed
                          ? 'bg-red-500/10 border-red-500/40'
                          : 'bg-amber-500/10 border-amber-500/40'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-sm font-bold text-white flex items-center gap-2">
                            <span>{a.display_name || a.username}</span>
                            <span
                              className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                                isRed
                                  ? 'bg-red-500/30 text-red-200'
                                  : 'bg-amber-500/30 text-amber-200'
                              }`}
                            >
                              {isRed ? '🔴 SIAP DEMOTE' : '🟡 PERLU PERINGATAN'}
                            </span>
                          </div>
                          <p className="text-xs text-slate-300 mt-1">
                            Pasif selama <strong>{a.inactive_days} hari</strong> tanpa status izin (cek{' '}
                            {a.date_wib}).
                          </p>
                        </div>
                        <button
                          onClick={() => void handleDismissAlert(a.id)}
                          title="Tutup alert"
                          className="text-slate-400 hover:text-white cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          disabled={warningAlertId === a.id}
                          onClick={() => void handleSendWarning(a)}
                          className={`text-xs px-3 py-1.5 rounded-lg font-medium text-white flex items-center gap-1 cursor-pointer ${
                            isRed
                              ? 'bg-red-600 hover:bg-red-500'
                              : 'bg-amber-600 hover:bg-amber-500'
                          }`}
                        >
                          <AlertTriangle className="w-3.5 h-3.5" />
                          {a.warning_sent
                            ? 'Kirim Peringatan Ulang'
                            : warningAlertId === a.id
                            ? 'Mengirim...'
                            : 'Kirim Peringatan via Bot'}
                        </button>
                        <button
                          onClick={() => onOpenChat(a.discord_user_id, a.username || a.display_name)}
                          className="text-xs px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center gap-1 cursor-pointer"
                        >
                          <MessageSquare className="w-3.5 h-3.5" /> Chat
                        </button>
                        {a.warning_sent === 1 && (
                          <span className="text-[11px] text-emerald-300 flex items-center gap-1 ml-auto">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Sudah Diperingatkan
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-1 bg-slate-900 border border-slate-800 p-1 rounded-lg text-xs">
              {(['week', 'month', 'all'] as const).map((r) => (
                <button
                  key={r}
                  onClick={() => setRange(r)}
                  className={`px-3 py-1 rounded-md cursor-pointer ${
                    range === r ? 'bg-slate-800 text-white font-medium' : 'text-slate-400'
                  }`}
                >
                  {r === 'week' ? 'Minggu Ini' : r === 'month' ? 'Bulan Ini' : 'Semua'}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => void handleSync()}
                disabled={syncing}
                className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                Sync Staff
              </button>
              <button
                onClick={() => void handleRunCheck()}
                disabled={checking}
                className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-amber-600/20 hover:bg-amber-600/30 text-amber-300 border border-amber-500/30 cursor-pointer"
              >
                <Clock className="w-3.5 h-3.5" />
                Cek Ghosting Sekarang
              </button>
              <a
                href={`/api/staff-tracker/export/csv?range=${range}`}
                className="flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
              >
                <Download className="w-3.5 h-3.5" /> CSV
              </a>
            </div>
          </div>

          {/* Weekly / Monthly Recap Summary Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800">
              <div className="text-[11px] text-slate-400">
                Capai Target ({range === 'month' ? 'Bulanan' : range === 'week' ? 'Mingguan' : 'Total'})
              </div>
              <div className="text-xl font-bold text-emerald-400 mt-0.5">
                {metTargetCount} / {activeNonLeave.length}
              </div>
              <div className="text-[10px] text-slate-500">
                Belum capai: {missedTargetCount} staff (target {effectiveTargetDays} hari)
              </div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800">
              <div className="text-[11px] text-slate-400">Total Chat General</div>
              <div className="text-xl font-bold text-white mt-0.5">{totalGeneralChats}</div>
              <div className="text-[10px] text-slate-500">Akumulasi seluruh staff</div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800">
              <div className="text-[11px] text-slate-400">Total Voice Anti-AFK</div>
              <div className="text-xl font-bold text-indigo-300 mt-0.5">
                {formatVoice(totalVoiceMins)}
              </div>
              <div className="text-[10px] text-slate-500">Hanya voice aktif non-AFK</div>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-900 border border-slate-800">
              <div className="text-[11px] text-slate-400">🏆 Top Performer</div>
              <div className="text-sm font-bold text-amber-300 mt-1 truncate">
                {topPerformer ? topPerformer.display_name || topPerformer.username : '-'}
              </div>
              <div className="text-[10px] text-slate-500 truncate">
                {topPerformer
                  ? `${topPerformer.active_days}h • ${topPerformer.general_messages} chat • ${formatVoice(topPerformer.voice_minutes)}`
                  : 'Belum ada data'}
              </div>
            </div>
          </div>

          {/* Staff Table */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950/70 text-slate-400 uppercase text-[11px] border-b border-slate-800">
                <tr>
                  <th className="p-3">Staff & Divisi</th>
                  <th className="p-3">KPI / Grade</th>
                  <th className="p-3">Hari Aktif</th>
                  <th className="p-3">General Chat</th>
                  <th className="p-3">Voice (Anti-AFK)</th>
                  <th className="p-3">PR (Sapa / Revival)</th>
                  <th className="p-3">Mod / Tugas Divisi</th>
                  <th className="p-3">Status</th>
                  <th className="p-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {staff.length === 0 && (
                  <tr>
                    <td colSpan={9} className="p-8 text-center text-slate-500">
                      Belum ada data staff. Buka tab <strong>Pengaturan</strong> untuk memilih Role Seasonal Staff & Channel, lalu klik <strong>Sync Staff</strong>!
                    </td>
                  </tr>
                )}
                {[...staff]
                  .sort(
                    (a, b) =>
                      computeKpi(b, effectiveTargetDays, dailyChatTarget).score -
                      computeKpi(a, effectiveTargetDays, dailyChatTarget).score
                  )
                  .map((s) => {
                  const modTotal = s.mod_timeouts + s.mod_kicks + s.mod_bans + s.mod_logs;
                  const kpi = computeKpi(s, effectiveTargetDays, dailyChatTarget);
                  const pct =
                    range === 'week'
                      ? Math.min(100, Math.round((s.active_days / Math.max(1, targetDays)) * 100))
                      : 100;
                  return (
                    <tr key={s.discord_user_id} className="hover:bg-slate-800/40">
                      <td className="p-3">
                        <div className="font-semibold text-white">{s.display_name || s.username}</div>
                        <div className="text-[11px] text-indigo-300">
                          {s.division}
                          {(s.appreciation_count > 0 || s.warning_count > 0) && (
                            <span className="ml-1.5 text-[10px] text-slate-400">
                              (⭐{s.appreciation_count || 0} / ⚠️{s.warning_count || 0})
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="p-3">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${kpi.badge}`}
                          >
                            {kpi.grade}
                          </span>
                          <span className="font-semibold text-white">{kpi.score}</span>
                        </div>
                      </td>
                      <td className="p-3">
                        <div className="font-semibold text-white">
                          {s.active_days} hari
                          {range === 'week' ? ` / ${targetDays}` : ''}
                        </div>
                        {range === 'week' && (
                          <div className="w-20 h-1.5 bg-slate-800 rounded-full overflow-hidden mt-1">
                            <div
                              className={`h-full ${
                                s.active_days >= targetDays ? 'bg-emerald-500' : 'bg-amber-500'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        )}
                      </td>
                      <td className="p-3 text-slate-200 font-medium">{s.general_messages}</td>
                      <td className="p-3 text-slate-200 font-medium">
                        {formatVoice(s.voice_minutes)}
                      </td>
                      <td className="p-3 text-slate-300">
                        {s.pr_new_member_greets} sapa •{' '}
                        <strong className="text-emerald-400">{s.pr_revivals} revival</strong>
                      </td>
                      <td className="p-3 text-slate-300">
                        {modTotal > 0 && (
                          <div>
                            Mod: {s.mod_timeouts}T / {s.mod_kicks}K / {s.mod_bans}B / {s.mod_logs}L
                          </div>
                        )}
                        {s.division_tasks > 0 && (
                          <div className="text-amber-300">Tugas: {s.division_tasks}</div>
                        )}
                        {modTotal === 0 && s.division_tasks === 0 && (
                          <span className="text-slate-600">-</span>
                        )}
                      </td>
                      <td className="p-3">
                        {s.is_on_leave ? (
                          <span
                            title={s.leave_note}
                            className="px-2 py-0.5 rounded-full bg-sky-500/20 text-sky-300 text-[10px] font-medium"
                          >
                            🏖️ Izin
                          </span>
                        ) : s.inactive_days >= 6 ? (
                          <span className="px-2 py-0.5 rounded-full bg-red-500/20 text-red-300 text-[10px] font-semibold">
                            🔴 Pasif {s.inactive_days}h
                          </span>
                        ) : s.inactive_days >= 4 ? (
                          <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-semibold">
                            🟡 Pasif {s.inactive_days}h
                          </span>
                        ) : (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-medium">
                            🟢 Aktif
                          </span>
                        )}
                      </td>
                      <td className="p-3 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1">
                          {s.active_days >= effectiveTargetDays ? (
                            <button
                              onClick={() => openFeedbackModal(s, 'appreciation')}
                              title="Kirim DM Apresiasi (Target Tercapai)"
                              className="px-2 py-1 rounded bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 flex items-center gap-1 cursor-pointer"
                            >
                              <Star className="w-3 h-3" /> Apresiasi
                            </button>
                          ) : (
                            s.is_on_leave === 0 && (
                              <button
                                onClick={() => openFeedbackModal(s, 'warning')}
                                title="Kirim DM Teguran (Belum Capai Target)"
                                className="px-2 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 flex items-center gap-1 cursor-pointer"
                              >
                                <AlertTriangle className="w-3 h-3" /> Tegur
                              </button>
                            )
                          )}
                          <button
                            onClick={() => void openDetail(s)}
                            className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                          >
                            Detail
                          </button>
                          <button
                            onClick={() => {
                              setLeaveTarget(s);
                              setLeaveNote(s.leave_note || '');
                            }}
                            className="px-2 py-1 rounded bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 cursor-pointer"
                          >
                            {s.is_on_leave ? 'Cabut Izin' : 'Izin'}
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === 'logs' && (
        <div className="space-y-6">
          {/* Today's Staff Checklist */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-white">
                  Checklist Keaktifan Staff Hari Ini ({todayDateWib || 'WIB'})
                </h2>
                <p className="text-[11px] text-slate-400">
                  Target Chat General: <strong className="text-white">{dailyChatTarget} pesan/hari</strong> •
                  Selesai Target:{' '}
                  <strong className="text-emerald-400">
                    {completedTodayCount} / {todayChecklist.length} Staff
                  </strong>
                </p>
              </div>
              <button
                onClick={() => void loadLogs()}
                className="flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Refresh
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-950/70 text-slate-400 uppercase text-[11px] border-b border-slate-800">
                  <tr>
                    <th className="p-3">Staff</th>
                    <th className="p-3">Chat General</th>
                    <th className="p-3">Sapa Member Baru</th>
                    <th className="p-3">Voice Hari Ini</th>
                    <th className="p-3">Mod / Tugas</th>
                    <th className="p-3 text-right">Log</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {todayChecklist.length === 0 && (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-slate-500">
                        Belum ada staff terdaftar. Klik Sync Staff dulu di tab Performa.
                      </td>
                    </tr>
                  )}
                  {todayChecklist.map((c) => (
                    <tr key={c.discord_user_id} className="hover:bg-slate-800/40">
                      <td className="p-3">
                        <div className="font-semibold text-white">
                          {c.display_name || c.username}
                          {c.is_on_leave === 1 && (
                            <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300">
                              Izin
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-indigo-300">{c.division}</div>
                      </td>
                      <td className="p-3">
                        {(() => {
                          const pct = Math.min(
                            100,
                            Math.round((c.general_messages / Math.max(1, dailyChatTarget)) * 100)
                          );
                          const done = c.general_messages >= dailyChatTarget;
                          return (
                            <div className="space-y-1">
                              <div className="flex items-center gap-1.5">
                                {done ? (
                                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-semibold">
                                    ✅ Selesai ({c.general_messages}/{dailyChatTarget})
                                  </span>
                                ) : c.general_messages > 0 ? (
                                  <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-medium">
                                    ⏳ {c.general_messages}/{dailyChatTarget} ({pct}%)
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-full bg-red-500/15 text-red-300">
                                    ❌ 0/{dailyChatTarget}
                                  </span>
                                )}
                              </div>
                              <div className="w-28 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                                <div
                                  className={`h-full transition-all ${
                                    done
                                      ? 'bg-emerald-500'
                                      : c.general_messages > 0
                                      ? 'bg-amber-500'
                                      : 'bg-red-500/40'
                                  }`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          );
                        })()}
                      </td>
                      <td className="p-3">
                        {c.greeted_today ? (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-medium">
                            👋 {c.pr_new_member_greets}x sapa
                          </span>
                        ) : (
                          <span className="text-slate-500">➖ Belum</span>
                        )}
                      </td>
                      <td className="p-3">
                        {c.voiced_today ? (
                          <span className="text-emerald-300 font-medium">
                            🎙️ {formatVoice(c.voice_minutes)}
                          </span>
                        ) : (
                          <span className="text-slate-500">➖</span>
                        )}
                      </td>
                      <td className="p-3 text-slate-300">
                        {c.mod_actions > 0 || c.division_tasks > 0 ? (
                          <span>
                            Mod {c.mod_actions} • Tugas {c.division_tasks}
                          </span>
                        ) : (
                          <span className="text-slate-600">-</span>
                        )}
                      </td>
                      <td className="p-3 text-right">
                        <button
                          onClick={() => setLogUserFilter(c.discord_user_id)}
                          className="text-[11px] px-2.5 py-1 rounded bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 cursor-pointer"
                        >
                          Lihat Log
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Activity Log Feed */}
          <div className="p-4 sm:p-5 rounded-xl bg-slate-900 border border-slate-800 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-white">Timeline Log Aktivitas Staff</h2>
              <div className="flex flex-wrap gap-2">
                <select
                  value={logUserFilter}
                  onChange={(e) => setLogUserFilter(e.target.value)}
                  className="px-2.5 py-1.5 bg-slate-950 border border-slate-800 rounded-lg text-xs text-white"
                >
                  <option value="all">Semua Staff</option>
                  {staff.map((s) => (
                    <option key={s.discord_user_id} value={s.discord_user_id}>
                      {s.display_name || s.username}
                    </option>
                  ))}
                </select>
                <select
                  value={logTypeFilter}
                  onChange={(e) => setLogTypeFilter(e.target.value)}
                  className="px-2.5 py-1.5 bg-slate-950 border border-slate-800 rounded-lg text-xs text-white"
                >
                  <option value="all">Semua Aktivitas</option>
                  <option value="general_chat">💬 General Chat</option>
                  <option value="pr_greet">👋 Sapa Member Baru</option>
                  <option value="pr_revival">🔥 PR Revival</option>
                  <option value="mod_action">🛡️ Mod Action</option>
                  <option value="division_task">📋 Tugas Divisi</option>
                </select>
              </div>
            </div>

            {activityLogs.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                Belum ada log aktivitas untuk filter ini.
              </p>
            ) : (
              <div className="space-y-2 max-h-[60vh] overflow-y-auto pr-1">
                {activityLogs.map((log) => {
                  const meta = ACTIVITY_META[log.activity_type] || {
                    label: log.activity_type,
                    color: 'bg-slate-800 text-slate-300',
                  };
                  return (
                    <div
                      key={log.id}
                      className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex flex-col gap-1 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-white">
                            {log.display_name || log.username}
                          </span>
                          <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${meta.color}`}>
                            {meta.label}
                          </span>
                          {log.channel_name && (
                            <span className="text-[11px] text-slate-400">#{log.channel_name}</span>
                          )}
                        </div>
                        <span className="text-[10px] text-slate-500">
                          {new Date(log.created_at + 'Z').toLocaleString('id-ID')}
                        </span>
                      </div>
                      <p className="text-slate-300 break-words">{log.summary}</p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'logs' && (
        <div className="space-y-6">
          {/* Today's Staff Checklist */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-white">
                  Checklist Keaktifan Staff Hari Ini ({todayDateWib || 'WIB'})
                </h2>
                <p className="text-[11px] text-slate-400">
                  Target Chat General: <strong className="text-white">{dailyChatTarget} pesan/hari</strong> •
                  Selesai Target:{' '}
                  <strong className="text-emerald-400">
                    {completedTodayCount} / {todayChecklist.length} Staff
                  </strong>
                </p>
              </div>
              <button
                onClick={() => void loadLogs()}
                className="flex items-center gap-1 text-xs px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" /> Refresh
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-950/70 text-slate-400 uppercase text-[11px] border-b border-slate-800">
                  <tr>
                    <th className="p-3">Staff</th>
                    <th className="p-3">Chat General</th>
                    <th className="p-3">Sapa Member Baru</th>
                    <th className="p-3">Voice Hari Ini</th>
                    <th className="p-3">Mod / Tugas</th>
                    <th className="p-3 text-right">Log</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {todayChecklist.length === 0 && (
                    <tr>
                      <td colSpan={6} className="p-6 text-center text-slate-500">
                        Belum ada staff terdaftar. Klik Sync Staff dulu di tab Performa.
                      </td>
                    </tr>
                  )}
                  {todayChecklist.map((c) => (
                    <tr key={c.discord_user_id} className="hover:bg-slate-800/40">
                      <td className="p-3">
                        <div className="font-semibold text-white">
                          {c.display_name || c.username}
                          {c.is_on_leave === 1 && (
                            <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-sky-500/20 text-sky-300">
                              Izin
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-indigo-300">{c.division}</div>
                      </td>
                      <td className="p-3">
                        {(() => {
                          const pct = Math.min(
                            100,
                            Math.round((c.general_messages / Math.max(1, dailyChatTarget)) * 100)
                          );
                          const done = c.general_messages >= dailyChatTarget;
                          return (
                            <div className="space-y-1">
                              <div className="flex items-center gap-1.5">
                                {done ? (
                                  <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-semibold">
                                    ✅ Selesai ({c.general_messages}/{dailyChatTarget})
                                  </span>
                                ) : c.general_messages > 0 ? (
                                  <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 font-medium">
                                    ⏳ {c.general_messages}/{dailyChatTarget} ({pct}%)
                                  </span>
                                ) : (
                                  <span className="px-2 py-0.5 rounded-full bg-red-500/15 text-red-300">
                                    ❌ 0/{dailyChatTarget}
                                  </span>
                                )}
                              </div>
                              <div className="w-28 h-1.5 bg-slate-800 rounded-full overflow-hidden">
                                <div
                                  className={`h-full transition-all ${
                                    done
                                      ? 'bg-emerald-500'
                                      : c.general_messages > 0
                                      ? 'bg-amber-500'
                                      : 'bg-red-500/40'
                                  }`}
                                  style={{ width: `${pct}%` }}
                                />
                              </div>
                            </div>
                          );
                        })()}
                      </td>
                      <td className="p-3">
                        {c.greeted_today ? (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-medium">
                            👋 {c.pr_new_member_greets}x sapa
                          </span>
                        ) : (
                          <span className="text-slate-500">➖ Belum</span>
                        )}
                      </td>
                      <td className="p-3">
                        {c.voiced_today ? (
                          <span className="text-emerald-300 font-medium">
                            🎙️ {formatVoice(c.voice_minutes)}
                          </span>
                        ) : (
                          <span className="text-slate-500">➖</span>
                        )}
                      </td>
                      <td className="p-3 text-slate-300">
                        {c.mod_actions > 0 || c.division_tasks > 0 ? (
                          <span>
                            Mod {c.mod_actions} • Tugas {c.division_tasks}
                          </span>
                        ) : (
                          <span className="text-slate-600">-</span>
                        )}
                      </td>
                      <td className="p-3 text-right">
                        <button
                          onClick={() => setLogUserFilter(c.discord_user_id)}
                          className="text-[11px] px-2.5 py-1 rounded bg-indigo-600/20 hover:bg-indigo-600/30 text-indigo-300 cursor-pointer"
                        >
                          Lihat Log
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Activity Log Feed */}
          <div className="p-4 sm:p-5 rounded-xl bg-slate-900 border border-slate-800 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-white">Timeline Log Aktivitas Staff</h2>
              <div className="flex flex-wrap gap-2">
                <select
                  value={logUserFilter}
                  onChange={(e) => setLogUserFilter(e.target.value)}
                  className="px-2.5 py-1.5 bg-slate-950 border border-slate-800 rounded-lg text-xs text-white"
                >
                  <option value="all">Semua Staff</option>
                  {staff.map((s) => (
                    <option key={s.discord_user_id} value={s.discord_user_id}>
                      {s.display_name || s.username}
                    </option>
                  ))}
                </select>
                <select
                  value={logTypeFilter}
                  onChange={(e) => setLogTypeFilter(e.target.value)}
                  className="px-2.5 py-1.5 bg-slate-950 border border-slate-800 rounded-lg text-xs text-white"
                >
                  <option value="all">Semua Aktivitas</option>
                  <option value="general_chat">💬 General Chat</option>
                  <option value="pr_greet">👋 Sapa Member Baru</option>
                  <option value="pr_revival">🔥 PR Revival</option>
                  <option value="mod_action">🛡️ Mod Action</option>
                  <option value="division_task">📋 Tugas Divisi</option>
                </select>
              </div>
            </div>

            {activityLogs.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                Belum ada log aktivitas untuk filter ini.
              </p>
            ) : (
              <div className="space-y-2 max-h-[60vh] overflow-y-auto pr-1">
                {activityLogs.map((log) => {
                  const meta = ACTIVITY_META[log.activity_type] || {
                    label: log.activity_type,
                    color: 'bg-slate-800 text-slate-300',
                  };
                  return (
                    <div
                      key={log.id}
                      className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex flex-col gap-1 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-white">
                            {log.display_name || log.username}
                          </span>
                          <span className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${meta.color}`}>
                            {meta.label}
                          </span>
                          {log.channel_name && (
                            <span className="text-[11px] text-slate-400">#{log.channel_name}</span>
                          )}
                        </div>
                        <span className="text-[10px] text-slate-500">
                          {new Date(log.created_at + 'Z').toLocaleString('id-ID')}
                        </span>
                      </div>
                      <p className="text-slate-300 break-words">{log.summary}</p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {tab === 'meetings' && (
        <div className="space-y-6">
          {/* Snapshot Live Voice Meeting */}
          <form
            onSubmit={handleSnapshotMeeting}
            className="p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-3"
          >
            <div>
              <h2 className="text-sm font-bold text-white">🎙️ Catat Absensi Rapat Voice Otomatis</h2>
              <p className="text-xs text-slate-400 mt-0.5">
                Saat rapat berlangsung di Voice Channel, klik tombol di bawah — bot otomatis mencatat staff yang <strong>Hadir</strong> di VC, sedang <strong>Izin</strong>, atau <strong>Alpha</strong>!
              </p>
            </div>
            <div className="grid sm:grid-cols-3 gap-3 items-end">
              <div>
                <label className="text-xs text-slate-400 block mb-1">Judul Rapat *</label>
                <input
                  required
                  value={newMeetingTitle}
                  onChange={(e) => setNewMeetingTitle(e.target.value)}
                  placeholder="Contoh: Rapat Evaluasi Mingguan"
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-white"
                />
              </div>
              <div>
                <label className="text-xs text-slate-400 block mb-1">Voice Channel Rapat *</label>
                <select
                  required
                  value={newMeetingVcId}
                  onChange={(e) => setNewMeetingVcId(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-white"
                >
                  <option value="">— Pilih Voice Channel —</option>
                  {voiceChannels.map((vc) => (
                    <option key={vc.id} value={vc.id}>
                      🔊 {vc.name} ({vc.memberCount} orang di VC)
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                disabled={creatingMeeting || !newMeetingVcId}
                className="py-2 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
              >
                {creatingMeeting ? 'Merekam...' : 'Catat Absen Sekarang'}
              </button>
            </div>
          </form>

          {/* Meetings History */}
          <div className="grid md:grid-cols-2 gap-4">
            <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-3">
              <h3 className="text-sm font-semibold text-white">Riwayat Rapat ({meetings.length})</h3>
              {meetings.length === 0 ? (
                <p className="text-xs text-slate-500 py-6 text-center">Belum ada absensi rapat tercatat.</p>
              ) : (
                <div className="space-y-2 max-h-[55vh] overflow-y-auto">
                  {meetings.map((m) => (
                    <div
                      key={m.id}
                      onClick={() => void loadMeetingAttendance(m)}
                      className={`p-3 rounded-xl border cursor-pointer transition ${
                        selectedMeeting?.id === m.id
                          ? 'bg-slate-800 border-indigo-500'
                          : 'bg-slate-950 border-slate-800 hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="font-semibold text-xs text-white">{m.title}</div>
                          <div className="text-[11px] text-slate-400">
                            🔊 {m.voice_channel_name} • {m.date_wib}
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          <a
                            href={`/api/staff-tracker/meetings/${m.id}/export/csv`}
                            onClick={(e) => e.stopPropagation()}
                            className="p-1 rounded hover:bg-slate-700 text-slate-400 hover:text-white"
                            title="Export CSV"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </a>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleDeleteMeeting(m.id);
                            }}
                            className="p-1 rounded hover:bg-red-500/20 text-slate-500 hover:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                      <div className="flex gap-2 mt-2 text-[11px]">
                        <span className="text-emerald-400">✅ Hadir: {m.hadir_count || 0}</span>
                        <span className="text-sky-400">🏖️ Izin: {m.izin_count || 0}</span>
                        <span className="text-red-400">❌ Alpha: {m.alpha_count || 0}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Selected Meeting Roster */}
            <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-3">
              <h3 className="text-sm font-semibold text-white">
                {selectedMeeting ? `Detail Kehadiran: ${selectedMeeting.title}` : 'Pilih Rapat di Sebelah Kiri'}
              </h3>
              {selectedMeeting && (
                <div className="space-y-1.5 max-h-[55vh] overflow-y-auto">
                  {meetingAttendance.map((a) => (
                    <div
                      key={a.id}
                      className="p-2.5 rounded-lg bg-slate-950 border border-slate-800 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-white truncate">
                          {a.display_name || a.username}
                        </div>
                        <div className="text-[10px] text-slate-500">{a.division}</div>
                      </div>
                      <select
                        value={a.status}
                        onChange={(e) =>
                          void handleChangeAttendance(
                            a.id,
                            e.target.value as 'hadir' | 'izin' | 'alpha'
                          )
                        }
                        className={`px-2 py-1 rounded-md border text-[11px] font-medium ${
                          a.status === 'hadir'
                            ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                            : a.status === 'izin'
                            ? 'bg-sky-500/15 border-sky-500/30 text-sky-300'
                            : 'bg-red-500/15 border-red-500/30 text-red-300'
                        }`}
                      >
                        <option value="hadir">✅ Hadir</option>
                        <option value="izin">🏖️ Izin</option>
                        <option value="alpha">❌ Alpha</option>
                      </select>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'settings' && settings && (
        <form
          onSubmit={handleSaveSettings}
          className="p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-5"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-white">Konfigurasi Silent Staff Tracker</h2>
            <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.enabled}
                onChange={(e) => setSettings({ ...settings, enabled: e.target.checked })}
              />
              Aktifkan Tracking Senyap
            </label>
          </div>

          {/* Multi-select Seasonal Staff Roles */}
          <div>
            <label className="text-xs text-slate-400 block mb-1.5">
              Role Seasonal Staff yang Diawasi — bisa pilih lebih dari 1 ({settings.seasonalStaffRoleIds.length} dipilih)
            </label>
            <div className="max-h-36 overflow-y-auto flex flex-wrap gap-1.5 p-2.5 rounded-xl bg-slate-950 border border-slate-800">
              {roles.length === 0 && (
                <span className="text-xs text-slate-500">Daftar role belum termuat (pastikan bot online).</span>
              )}
              {roles.map((r) => {
                const active = settings.seasonalStaffRoleIds.includes(r.id);
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() =>
                      setSettings({
                        ...settings,
                        seasonalStaffRoleIds: toggleIdInList(settings.seasonalStaffRoleIds, r.id),
                      })
                    }
                    className={`text-xs px-2.5 py-1 rounded-lg flex items-center gap-1.5 transition cursor-pointer ${
                      active
                        ? 'bg-indigo-600 text-white font-medium'
                        : 'bg-slate-900 border border-slate-800 text-slate-400 hover:text-white'
                    }`}
                  >
                    <span
                      className="w-2 h-2 rounded-full shrink-0"
                      style={{ backgroundColor: r.color !== '#000000' ? r.color : '#94a3b8' }}
                    />
                    @{r.name}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div>
              <label className="text-xs text-slate-400 block mb-1">Role Divisi PR</label>
              <select
                value={settings.prRoleId}
                onChange={(e) => setSettings({ ...settings, prRoleId: e.target.value })}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-white"
              >
                <option value="">— Pilih Role PR —</option>
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    @{r.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs text-slate-400 block mb-1">Role Moderator</label>
              <select
                value={settings.modRoleId}
                onChange={(e) => setSettings({ ...settings, modRoleId: e.target.value })}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-white"
              >
                <option value="">— Pilih Role Mod —</option>
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    @{r.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs text-slate-400 block mb-1">Target Hari Aktif / Minggu</label>
              <input
                type="number"
                min={1}
                max={7}
                value={settings.weeklyTargetDays}
                onChange={(e) =>
                  setSettings({ ...settings, weeklyTargetDays: Number(e.target.value) })
                }
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-white"
              />
            </div>

            <div>
              <label className="text-xs text-slate-400 block mb-1">
                Target Chat General / Hari
              </label>
              <input
                type="number"
                min={1}
                max={5000}
                value={settings.dailyChatTarget}
                onChange={(e) =>
                  setSettings({ ...settings, dailyChatTarget: Number(e.target.value) })
                }
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-white"
              />
            </div>
          </div>

          {/* General Categories */}
          <div>
            <label className="text-xs text-slate-400 block mb-1.5">
              Kategori General (Semua channel di dalam kategori ini otomatis dihitung)
            </label>
            <div className="flex flex-wrap gap-1.5">
              {categories.map((cat) => {
                const active = settings.generalCategoryIds.includes(cat.id);
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() =>
                      setSettings({
                        ...settings,
                        generalCategoryIds: toggleIdInList(settings.generalCategoryIds, cat.id),
                      })
                    }
                    className={`text-xs px-2.5 py-1 rounded-lg cursor-pointer ${
                      active
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-950 border border-slate-800 text-slate-400'
                    }`}
                  >
                    📁 {cat.name}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Specific General Channels */}
          <div>
            <label className="text-xs text-slate-400 block mb-1.5">
              Atau Pilih Channel General Spesifik
            </label>
            <div className="max-h-32 overflow-y-auto flex flex-wrap gap-1.5 p-2 rounded-xl bg-slate-950 border border-slate-800">
              {channels.map((ch) => {
                const active = settings.generalChannelIds.includes(ch.id);
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() =>
                      setSettings({
                        ...settings,
                        generalChannelIds: toggleIdInList(settings.generalChannelIds, ch.id),
                      })
                    }
                    className={`text-[11px] px-2 py-1 rounded-md cursor-pointer ${
                      active ? 'bg-emerald-600 text-white' : 'bg-slate-900 text-slate-400'
                    }`}
                  >
                    #{ch.name}
                  </button>
                );
              })}
            </div>
          </div>

          {/* #mod-log */}
          <div>
            <label className="text-xs text-slate-400 block mb-1">Channel #mod-log</label>
            <select
              value={settings.modLogChannelId}
              onChange={(e) => setSettings({ ...settings, modLogChannelId: e.target.value })}
              className="w-full sm:w-80 px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-white"
            >
              <option value="">— Pilih Channel #mod-log —</option>
              {channels.map((ch) => (
                <option key={ch.id} value={ch.id}>
                  #{ch.name} {ch.parentName ? `(${ch.parentName})` : ''}
                </option>
              ))}
            </select>
          </div>

          {/* Division Archive Channels */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs text-slate-400">
                Mapping Channel Arsip Laporan Divisi (Event & Host, Creative, Staff Girls, dll)
              </label>
              <button
                type="button"
                onClick={() =>
                  setSettings({
                    ...settings,
                    divisionArchiveChannels: [
                      ...settings.divisionArchiveChannels,
                      { division: '', roleId: '', channelId: '' },
                    ],
                  })
                }
                className="text-xs text-indigo-400 hover:underline flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Tambah Divisi
              </button>
            </div>

            <div className="space-y-2">
              {settings.divisionArchiveChannels.map((row, idx) => (
                <div key={idx} className="grid sm:grid-cols-4 gap-2 items-center">
                  <input
                    value={row.division}
                    onChange={(e) => {
                      const next = [...settings.divisionArchiveChannels];
                      next[idx] = { ...row, division: e.target.value };
                      setSettings({ ...settings, divisionArchiveChannels: next });
                    }}
                    placeholder="Nama Divisi"
                    className="px-3 py-1.5 bg-slate-950 border border-slate-800 rounded-lg text-xs text-white"
                  />
                  <select
                    value={row.roleId}
                    onChange={(e) => {
                      const next = [...settings.divisionArchiveChannels];
                      next[idx] = { ...row, roleId: e.target.value };
                      setSettings({ ...settings, divisionArchiveChannels: next });
                    }}
                    className="px-3 py-1.5 bg-slate-950 border border-slate-800 rounded-lg text-xs text-white"
                  >
                    <option value="">— Role Divisi —</option>
                    {roles.map((r) => (
                      <option key={r.id} value={r.id}>
                        @{r.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={row.channelId}
                    onChange={(e) => {
                      const next = [...settings.divisionArchiveChannels];
                      next[idx] = { ...row, channelId: e.target.value };
                      setSettings({ ...settings, divisionArchiveChannels: next });
                    }}
                    className="px-3 py-1.5 bg-slate-950 border border-slate-800 rounded-lg text-xs text-white"
                  >
                    <option value="">— Channel Arsip —</option>
                    {channels.map((ch) => (
                      <option key={ch.id} value={ch.id}>
                        #{ch.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      setSettings({
                        ...settings,
                        divisionArchiveChannels: settings.divisionArchiveChannels.filter(
                          (_, i) => i !== idx
                        ),
                      })
                    }
                    className="p-1.5 rounded hover:bg-red-500/20 text-slate-500 hover:text-red-400 justify-self-start cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <button
            type="submit"
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            Simpan Pengaturan Tracker
          </button>
        </form>
      )}

      {/* Staff 30-day Detail & Rapor Rahasia Modal */}
      {detailStaff && (
        <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-5 max-h-[88dvh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-semibold text-white">
                  Rapor & Detail: {detailStaff.display_name || detailStaff.username}
                </h3>
                <p className="text-xs text-slate-400">
                  {detailStaff.division} • Pasif {detailStaff.inactive_days} hari
                </p>
              </div>
              <button onClick={() => setDetailStaff(null)} className="cursor-pointer">
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            {/* Rapor KPI & Apresiasi/Teguran */}
            {(() => {
              const kpi = computeKpi(detailStaff, effectiveTargetDays, dailyChatTarget);
              return (
                <div className="grid grid-cols-3 gap-2.5 text-center">
                  <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                    <div className="text-[11px] text-slate-400">Skor KPI & Grade</div>
                    <div className="text-lg font-bold text-white mt-0.5">
                      {kpi.score} <span className="text-amber-300">({kpi.grade})</span>
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                    <div className="text-[11px] text-slate-400">Total Apresiasi</div>
                    <div className="text-lg font-bold text-emerald-400 mt-0.5">
                      ⭐ {detailStaff.appreciation_count || 0}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
                    <div className="text-[11px] text-slate-400">Total Teguran</div>
                    <div className="text-lg font-bold text-red-400 mt-0.5">
                      ⚠️ {detailStaff.warning_count || 0}
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Private Owner Evaluation Notes */}
            <div className="space-y-2.5 p-3.5 rounded-xl bg-slate-950 border border-slate-800">
              <h4 className="text-xs font-semibold text-white">
                🔒 Catatan Evaluasi Rahasia Owner ({detailNotes.length})
              </h4>
              <form onSubmit={handleAddNote} className="flex gap-2">
                <input
                  value={newNoteText}
                  onChange={(e) => setNewNoteText(e.target.value)}
                  placeholder="Tambah catatan rapor (misal: sigap handle drama / sering telat rapat)..."
                  className="flex-1 px-3 py-1.5 bg-slate-900 border border-slate-800 rounded-lg text-xs text-white"
                />
                <button
                  type="submit"
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium cursor-pointer"
                >
                  Simpan
                </button>
              </form>
              {detailNotes.length > 0 && (
                <div className="space-y-1.5 max-h-36 overflow-y-auto pt-1">
                  {detailNotes.map((n) => (
                    <div
                      key={n.id}
                      className="p-2 rounded-lg bg-slate-900 border border-slate-800 flex items-start justify-between gap-2 text-xs"
                    >
                      <div>
                        <p className="text-slate-200">{n.note}</p>
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          {n.created_by} • {new Date(n.created_at + 'Z').toLocaleDateString('id-ID')}
                        </div>
                      </div>
                      <button
                        onClick={() => void handleDeleteNote(n.id)}
                        className="text-slate-500 hover:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {detailHistory.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                Belum ada log aktivitas harian tercatat.
              </p>
            ) : (
              <table className="w-full text-left text-xs">
                <thead className="text-slate-400 border-b border-slate-800">
                  <tr>
                    <th className="py-2">Tanggal (WIB)</th>
                    <th className="py-2">Chat</th>
                    <th className="py-2">Voice</th>
                    <th className="py-2">PR (Sapa/Rev)</th>
                    <th className="py-2">Mod / Tugas</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {detailHistory.map((h) => (
                    <tr key={h.id}>
                      <td className="py-2 font-mono text-slate-300">{h.date_wib}</td>
                      <td className="py-2 text-white">{h.general_messages}</td>
                      <td className="py-2 text-slate-200">{formatVoice(h.voice_minutes)}</td>
                      <td className="py-2 text-slate-300">
                        {h.pr_new_member_greets} / {h.pr_revivals}
                      </td>
                      <td className="py-2 text-slate-300">
                        Mod {h.mod_timeouts + h.mod_kicks + h.mod_bans + h.mod_logs} • Tugas{' '}
                        {h.division_tasks}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {/* Quick Appreciation / Warning Modal */}
      {feedbackTarget && (
        <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSendFeedback}
            className="w-full max-w-lg bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-white text-sm">
                {feedbackTarget.type === 'appreciation'
                  ? `🌟 Kirim Apresiasi ke ${feedbackTarget.staff.display_name || feedbackTarget.staff.username}`
                  : `⚠️ Kirim Teguran ke ${feedbackTarget.staff.display_name || feedbackTarget.staff.username}`}
              </h3>
              <button
                type="button"
                onClick={() => setFeedbackTarget(null)}
                className="cursor-pointer"
              >
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>

            <textarea
              rows={7}
              required
              value={feedbackMsg}
              onChange={(e) => setFeedbackMsg(e.target.value)}
              className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-white focus:outline-none focus:border-indigo-500"
            />

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setFeedbackTarget(null)}
                className="px-3 py-2 text-xs text-slate-300 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={feedbackSending}
                className={`px-4 py-2 rounded-lg text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer ${
                  feedbackTarget.type === 'appreciation'
                    ? 'bg-emerald-600 hover:bg-emerald-500'
                    : 'bg-amber-600 hover:bg-amber-500'
                }`}
              >
                <Send className="w-3.5 h-3.5" />
                {feedbackSending ? 'Mengirim...' : 'Kirim via DM Bot'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Toggle Izin (LOA) Modal */}
      {leaveTarget && (
        <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveLeave}
            className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-white text-sm">
                {leaveTarget.is_on_leave
                  ? `Aktifkan Kembali ${leaveTarget.display_name}`
                  : `Set Status Izin (LOA) — ${leaveTarget.display_name}`}
              </h3>
              <button type="button" onClick={() => setLeaveTarget(null)} className="cursor-pointer">
                <X className="w-4 h-4 text-slate-400" />
              </button>
            </div>
            {leaveTarget.is_on_leave === 0 ? (
              <div>
                <label className="text-xs text-slate-400 block mb-1">
                  Catatan Izin (Opsional — misal: Ujian sampai 5 Des)
                </label>
                <input
                  value={leaveNote}
                  onChange={(e) => setLeaveNote(e.target.value)}
                  placeholder="Alasan / durasi izin..."
                  className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-sm text-white"
                />
              </div>
            ) : (
              <p className="text-xs text-slate-300">
                Staff ini akan kembali masuk pemantauan ghosting harian 20.00 WIB.
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setLeaveTarget(null)}
                className="px-3 py-2 text-xs text-slate-300 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium cursor-pointer"
              >
                Simpan Status
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

