import {
  AuditLogEvent,
  ChannelType,
  type Client,
  type GuildBan,
  type GuildMember,
  type Message,
  type PartialGuildMember,
} from 'discord.js';
import { config } from './config.js';
import {
  addStaffActivityLog,
  getStaffProfile,
  getStaffTrackerSettings,
  incrementStaffDailyMetric,
  listStaffProfiles,
  upsertStaffAlert,
  upsertStaffProfile,
} from './db.js';
import { emitNotification } from './realtime.js';
import type { StaffTrackerSettings } from './types.js';

// ---- WIB Time Helpers ----

export function getWibDateString(date = new Date()): string {
  // Returns YYYY-MM-DD in Asia/Jakarta (WIB)
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function getWibStartOfWeekDateString(): string {
  const now = new Date();
  const wibStr = getWibDateString(now);
  const [y, m, d] = wibStr.split('-').map(Number);
  const utcDate = new Date(Date.UTC(y, m - 1, d));
  const day = utcDate.getUTCDay(); // 0=Sun..6=Sat
  const diffToMonday = day === 0 ? 6 : day - 1;
  utcDate.setUTCDate(utcDate.getUTCDate() - diffToMonday);
  return utcDate.toISOString().slice(0, 10);
}

export function getWibStartOfMonthDateString(): string {
  return `${getWibDateString().slice(0, 7)}-01`;
}

function getWibHourMinute(): { hour: number; minute: number; dateStr: string } {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jakarta',
    hour: 'numeric',
    minute: 'numeric',
    hour12: false,
  }).formatToParts(now);
  const hour = Number(parts.find((p) => p.type === 'hour')?.value || '0');
  const minute = Number(parts.find((p) => p.type === 'minute')?.value || '0');
  return { hour, minute, dateStr: getWibDateString(now) };
}

// ---- Division & Staff Detection ----

function detectDivision(member: GuildMember, cfg: StaffTrackerSettings): string {
  if (cfg.prRoleId && member.roles.cache.has(cfg.prRoleId)) return 'PR';
  if (cfg.modRoleId && member.roles.cache.has(cfg.modRoleId)) return 'Moderator';
  for (const d of cfg.divisionArchiveChannels) {
    if (d.roleId && member.roles.cache.has(d.roleId)) {
      return d.division || 'Divisi';
    }
  }
  return 'Seasonal Staff';
}

function isSeasonalStaffMember(member: GuildMember | null | undefined, cfg: StaffTrackerSettings): boolean {
  if (!member || member.user.bot) return false;
  if (cfg.seasonalStaffRoleIds.some((rid) => member.roles.cache.has(rid))) return true;
  if (cfg.seasonalStaffRoleId && member.roles.cache.has(cfg.seasonalStaffRoleId)) return true;
  if (cfg.prRoleId && member.roles.cache.has(cfg.prRoleId)) return true;
  if (cfg.modRoleId && member.roles.cache.has(cfg.modRoleId)) return true;
  for (const d of cfg.divisionArchiveChannels) {
    if (d.roleId && member.roles.cache.has(d.roleId)) return true;
  }
  return false;
}

function isGeneralChannel(message: Message, cfg: StaffTrackerSettings): boolean {
  if (cfg.generalChannelIds.includes(message.channelId)) return true;
  const parentId = 'parentId' in message.channel ? message.channel.parentId : null;
  if (parentId && cfg.generalCategoryIds.includes(parentId)) return true;
  return false;
}

// ---- In-Memory State for PR Revival & Anti-AFK Voice ----

const lastChannelMessageAt = new Map<string, number>();

interface RevivalWindow {
  staffId: string;
  startedAt: number;
  replyCount: number;
  counted: boolean;
}
const activeRevivals = new Map<string, RevivalWindow>();

// Track consecutive alone minutes per user in voice
const voiceAloneMinutes = new Map<string, number>();
let lastCronDateWib = '';

// ---- 1. Sync Staff Roster from Discord Guild ----

export async function syncSeasonalStaffFromGuild(client: Client): Promise<number> {
  const cfg = getStaffTrackerSettings();
  if (!config.guildId || !client.isReady()) return 0;

  try {
    const guild = await client.guilds.fetch(config.guildId);
    const members = await guild.members.fetch();
    let count = 0;

    for (const member of members.values()) {
      if (!isSeasonalStaffMember(member, cfg)) continue;
      upsertStaffProfile({
        discord_user_id: member.id,
        username: member.user.username,
        display_name: member.displayName,
        avatar: member.user.displayAvatarURL({ size: 64 }),
        division: detectDivision(member, cfg),
        touchActive: false,
      });
      count++;
    }
    return count;
  } catch (err) {
    console.error('[StaffTracker] Gagal sync daftar staff:', err);
    return 0;
  }
}

// ---- 2. Message Listener (Daily Active + General Chat + PR Greet/Revival + Mod-Log + Division Archive) ----

export async function handleTrackerMessage(message: Message): Promise<void> {
  if (!message.guild || message.author.bot) return;
  if (config.guildId && message.guild.id !== config.guildId) return;

  const cfg = getStaffTrackerSettings();
  if (!cfg.enabled) return;

  const now = Date.now();
  const dateWib = getWibDateString();
  const channelId = message.channelId;
  const content = message.content.trim();
  const member = message.member || (await message.guild.members.fetch(message.author.id).catch(() => null));
  const isStaff = isSeasonalStaffMember(member, cfg);

  // A. Check active PR Revival windows in General channels (any non-bot member reply counts!)
  if (isGeneralChannel(message, cfg)) {
    const prevMsgTime = lastChannelMessageAt.get(channelId) || 0;
    const rev = activeRevivals.get(channelId);

    if (rev) {
      if (now - rev.startedAt > 10 * 60 * 1000) {
        activeRevivals.delete(channelId);
      } else if (!rev.counted && message.author.id !== rev.staffId) {
        rev.replyCount += 1;
        if (rev.replyCount >= 5) {
          rev.counted = true;
          incrementStaffDailyMetric(rev.staffId, dateWib, 'pr_revivals', 1);
          const revProf = getStaffProfile(rev.staffId);
          const chName = 'name' in message.channel && message.channel.name ? message.channel.name : channelId;
          addStaffActivityLog({
            discord_user_id: rev.staffId,
            username: revProf?.username || rev.staffId,
            display_name: revProf?.display_name || revProf?.username || rev.staffId,
            division: revProf?.division || 'PR',
            activity_type: 'pr_revival',
            channel_name: chName,
            summary: `Berhasil menghidupkan chat sepi (>30m) dengan ${rev.replyCount} balasan member`,
            date_wib: dateWib,
          });
          activeRevivals.delete(channelId);
        }
      }
    }

    // Update last channel message timestamp
    lastChannelMessageAt.set(channelId, now);

    // B. Track Seasonal Staff General Chat (ignore < 3 chars & bot commands)
    const isCommand = /^[!/.?$-]/.test(content);
    const chName = 'name' in message.channel && message.channel.name ? message.channel.name : channelId;
    if (isStaff && member && content.length >= 3 && !isCommand) {
      const div = detectDivision(member, cfg);
      upsertStaffProfile({
        discord_user_id: member.id,
        username: member.user.username,
        display_name: member.displayName,
        avatar: member.user.displayAvatarURL({ size: 64 }),
        division: div,
        touchActive: true,
      });
      incrementStaffDailyMetric(member.id, dateWib, 'general_messages', 1);
      addStaffActivityLog({
        discord_user_id: member.id,
        username: member.user.username,
        display_name: member.displayName,
        division: div,
        activity_type: 'general_chat',
        channel_name: chName,
        summary: content.slice(0, 140),
        date_wib: dateWib,
      });

      // C. PR Division Specific Tracking (also detect new-member greeting for all tracked staff!)
      const isPR = cfg.prRoleId && member.roles.cache.has(cfg.prRoleId);
      if (isPR) {
        // C1. Revival Detector: channel was quiet > 30 minutes
        if (prevMsgTime > 0 && now - prevMsgTime >= 30 * 60 * 1000 && !activeRevivals.has(channelId)) {
          activeRevivals.set(channelId, {
            staffId: member.id,
            startedAt: now,
            replyCount: 0,
            counted: false,
          });
        }
      }

      // C2. Greeting / Replying to New Members (joined within last 7 days)
      const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
      const targetIds = new Set<string>();
      for (const u of message.mentions.users.values()) {
        if (!u.bot && u.id !== member.id) targetIds.add(u.id);
      }
      if (message.reference?.messageId) {
        const refMsg = await message.channel.messages
          .fetch(message.reference.messageId)
          .catch(() => null);
        if (refMsg && !refMsg.author.bot && refMsg.author.id !== member.id) {
          targetIds.add(refMsg.author.id);
        }
      }

      for (const tid of targetIds) {
        const targetMember =
          message.guild.members.cache.get(tid) ||
          (await message.guild.members.fetch(tid).catch(() => null));
        if (
          targetMember?.joinedTimestamp &&
          now - targetMember.joinedTimestamp <= sevenDaysMs
        ) {
          incrementStaffDailyMetric(member.id, dateWib, 'pr_new_member_greets', 1);
          addStaffActivityLog({
            discord_user_id: member.id,
            username: member.user.username,
            display_name: member.displayName,
            division: div,
            activity_type: 'pr_greet',
            channel_name: chName,
            summary: `Menyapa member baru @${targetMember.user.username}: "${content.slice(0, 100)}"`,
            date_wib: dateWib,
          });
          break; // Count once per message
        }
      }
    }
  }

  // D. Mod-Log Channel Counter
  if (cfg.modLogChannelId && channelId === cfg.modLogChannelId && isStaff && member) {
    const div = detectDivision(member, cfg);
    upsertStaffProfile({
      discord_user_id: member.id,
      username: member.user.username,
      display_name: member.displayName,
      avatar: member.user.displayAvatarURL({ size: 64 }),
      division: div,
      touchActive: true,
    });
    incrementStaffDailyMetric(member.id, dateWib, 'mod_logs', 1);
    addStaffActivityLog({
      discord_user_id: member.id,
      username: member.user.username,
      display_name: member.displayName,
      division: div,
      activity_type: 'mod_action',
      channel_name: 'name' in message.channel && message.channel.name ? message.channel.name : 'mod-log',
      summary: `Post #mod-log: ${content.slice(0, 120) || '(Lampiran)'}`,
      date_wib: dateWib,
    });
  }

  // E. Division Archive Task Counter (Event & Host, Creative, Staff Girls, etc.)
  if (isStaff && member) {
    const matchedArchive = cfg.divisionArchiveChannels.find(
      (d) => d.channelId && d.channelId === channelId
    );
    if (matchedArchive && (content.length >= 3 || message.attachments.size > 0)) {
      const div = matchedArchive.division || detectDivision(member, cfg);
      upsertStaffProfile({
        discord_user_id: member.id,
        username: member.user.username,
        display_name: member.displayName,
        avatar: member.user.displayAvatarURL({ size: 64 }),
        division: div,
        touchActive: true,
      });
      incrementStaffDailyMetric(member.id, dateWib, 'division_tasks', 1);
      addStaffActivityLog({
        discord_user_id: member.id,
        username: member.user.username,
        display_name: member.displayName,
        division: div,
        activity_type: 'division_task',
        channel_name: 'name' in message.channel && message.channel.name ? message.channel.name : div,
        summary: content.slice(0, 140) || `[${message.attachments.size} Lampiran Bukti Kerja]`,
        date_wib: dateWib,
      });
    }
  }
}

// ---- 3. Moderator Audit Log Tracking (Timeout, Kick, Ban) ----

async function creditModAction(
  guild: GuildMember['guild'],
  executorId: string,
  metric: 'mod_timeouts' | 'mod_kicks' | 'mod_bans'
): Promise<void> {
  const cfg = getStaffTrackerSettings();
  if (!cfg.enabled) return;

  const executorMember =
    guild.members.cache.get(executorId) || (await guild.members.fetch(executorId).catch(() => null));
  if (!isSeasonalStaffMember(executorMember, cfg) && !getStaffProfile(executorId)) return;

  if (executorMember) {
    const div = detectDivision(executorMember, cfg);
    upsertStaffProfile({
      discord_user_id: executorMember.id,
      username: executorMember.user.username,
      display_name: executorMember.displayName,
      avatar: executorMember.user.displayAvatarURL({ size: 64 }),
      division: div,
      touchActive: true,
    });
    const labelMap = {
      mod_timeouts: 'Timeout member',
      mod_kicks: 'Kick member',
      mod_bans: 'Ban member',
    };
    addStaffActivityLog({
      discord_user_id: executorMember.id,
      username: executorMember.user.username,
      display_name: executorMember.displayName,
      division: div,
      activity_type: 'mod_action',
      channel_name: 'Audit Log',
      summary: labelMap[metric],
      date_wib: getWibDateString(),
    });
  }
  incrementStaffDailyMetric(executorId, getWibDateString(), metric, 1);
}

export async function handleTrackerModTimeout(
  oldMember: GuildMember | PartialGuildMember,
  newMember: GuildMember
): Promise<void> {
  if (config.guildId && newMember.guild.id !== config.guildId) return;
  const oldUntil = oldMember.communicationDisabledUntilTimestamp || 0;
  const newUntil = newMember.communicationDisabledUntilTimestamp || 0;
  if (newUntil <= Date.now() || newUntil === oldUntil) return;

  try {
    const logs = await newMember.guild.fetchAuditLogs({
      type: AuditLogEvent.MemberUpdate,
      limit: 5,
    });
    const entry = logs.entries.find(
      (e) => e.targetId === newMember.id && Date.now() - e.createdTimestamp < 15_000
    );
    if (entry?.executorId) {
      await creditModAction(newMember.guild, entry.executorId, 'mod_timeouts');
    }
  } catch {
    // Ignore audit log errors
  }
}

export async function handleTrackerModKick(member: GuildMember | PartialGuildMember): Promise<void> {
  if (config.guildId && member.guild.id !== config.guildId) return;
  try {
    const logs = await member.guild.fetchAuditLogs({
      type: AuditLogEvent.MemberKick,
      limit: 5,
    });
    const entry = logs.entries.find(
      (e) => e.targetId === member.id && Date.now() - e.createdTimestamp < 15_000
    );
    if (entry?.executorId) {
      await creditModAction(member.guild, entry.executorId, 'mod_kicks');
    }
  } catch {
    // Ignore
  }
}

export async function handleTrackerModBan(ban: GuildBan): Promise<void> {
  if (config.guildId && ban.guild.id !== config.guildId) return;
  try {
    const logs = await ban.guild.fetchAuditLogs({
      type: AuditLogEvent.MemberBanAdd,
      limit: 5,
    });
    const entry = logs.entries.find(
      (e) => e.targetId === ban.user.id && Date.now() - e.createdTimestamp < 15_000
    );
    if (entry?.executorId) {
      await creditModAction(ban.guild, entry.executorId, 'mod_bans');
    }
  } catch {
    // Ignore
  }
}

// ---- 4. Anti-AFK Voice Tracker & 20.00 WIB Ghosting Cron ----

async function tickVoiceTracker(client: Client): Promise<void> {
  const cfg = getStaffTrackerSettings();
  if (!cfg.enabled || !client.isReady() || !config.guildId) return;

  const guild = client.guilds.cache.get(config.guildId);
  if (!guild) return;

  const dateWib = getWibDateString();
  const seenInVoice = new Set<string>();

  for (const vs of guild.voiceStates.cache.values()) {
    const channel = vs.channel;
    const member = vs.member;
    if (!channel || !member || member.user.bot) continue;
    if (!isSeasonalStaffMember(member, cfg)) continue;

    seenInVoice.add(member.id);

    // Pause if in AFK channel or selfDeaf / serverDeaf
    if (guild.afkChannelId && channel.id === guild.afkChannelId) continue;
    if (vs.selfDeaf || vs.serverDeaf) continue;

    // Count non-bot humans in this voice channel
    const humansInChannel = channel.members.filter((m) => !m.user.bot).size;
    if (humansInChannel <= 1) {
      const alone = (voiceAloneMinutes.get(member.id) || 0) + 1;
      voiceAloneMinutes.set(member.id, alone);
      if (alone > 10) {
        // Pause timer if alone > 10 minutes
        continue;
      }
    } else {
      voiceAloneMinutes.set(member.id, 0);
    }

    upsertStaffProfile({
      discord_user_id: member.id,
      username: member.user.username,
      display_name: member.displayName,
      avatar: member.user.displayAvatarURL({ size: 64 }),
      division: detectDivision(member, cfg),
      touchActive: true,
    });
    incrementStaffDailyMetric(member.id, dateWib, 'voice_minutes', 1);
  }

  // Cleanup alone counter for users who left voice
  for (const uid of voiceAloneMinutes.keys()) {
    if (!seenInVoice.has(uid)) {
      voiceAloneMinutes.delete(uid);
    }
  }
}

export function runGhostingCheck(): { yellowCount: number; redCount: number } {
  const cfg = getStaffTrackerSettings();
  if (!cfg.enabled) return { yellowCount: 0, redCount: 0 };

  const profiles = listStaffProfiles();
  const dateWib = getWibDateString();
  const nowMs = Date.now();
  let yellowCount = 0;
  let redCount = 0;

  for (const p of profiles) {
    if (p.is_on_leave === 1) continue;

    const refMs = p.last_active_at
      ? new Date(p.last_active_at).getTime()
      : new Date(p.created_at + 'Z').getTime();
    const inactiveDays = Math.floor((nowMs - refMs) / (24 * 60 * 60 * 1000));

    if (inactiveDays >= 6) {
      upsertStaffAlert({
        discord_user_id: p.discord_user_id,
        username: p.username,
        display_name: p.display_name,
        alert_level: 'red',
        inactive_days: inactiveDays,
        date_wib: dateWib,
      });
      redCount++;
    } else if (inactiveDays >= 4) {
      upsertStaffAlert({
        discord_user_id: p.discord_user_id,
        username: p.username,
        display_name: p.display_name,
        alert_level: 'yellow',
        inactive_days: inactiveDays,
        date_wib: dateWib,
      });
      yellowCount++;
    }
  }

  if (yellowCount > 0 || redCount > 0) {
    emitNotification({
      type: 'broadcast',
      title: '🕵️ Staff Tracker — Laporan Ghosting 20.00 WIB',
      body: `🔴 Siap Demote: ${redCount} staff • 🟡 Perlu Peringatan: ${yellowCount} staff`,
    });
  }

  return { yellowCount, redCount };
}

let trackerIntervalStarted = false;

export function startStaffTrackerSchedulers(client: Client): void {
  if (trackerIntervalStarted) return;
  trackerIntervalStarted = true;

  // Run every 60 seconds: voice anti-AFK ticker + 20.00 WIB daily ghosting cron
  setInterval(() => {
    void tickVoiceTracker(client);

    const { hour, minute, dateStr } = getWibHourMinute();
    if (hour === 20 && minute === 0 && lastCronDateWib !== dateStr) {
      lastCronDateWib = dateStr;
      runGhostingCheck();
    }
  }, 60_000);
}

// Helper for Owner Settings Dropdowns (includes Voice Channels for Meeting Attendance!)
export async function listGuildRolesAndChannels(client: Client) {
  if (!client.isReady() || !config.guildId) {
    return { roles: [], channels: [], categories: [], voiceChannels: [] };
  }
  try {
    const guild = await client.guilds.fetch(config.guildId);
    const [rolesCol, channelsCol] = await Promise.all([
      guild.roles.fetch(),
      guild.channels.fetch(),
    ]);

    const roles = Array.from(rolesCol.values())
      .filter((r) => !r.managed && r.id !== guild.id)
      .sort((a, b) => b.position - a.position)
      .map((r) => ({ id: r.id, name: r.name, color: r.hexColor }));

    const categories = Array.from(channelsCol.values())
      .filter((c): c is NonNullable<typeof c> => Boolean(c && c.type === ChannelType.GuildCategory))
      .sort((a, b) => a.rawPosition - b.rawPosition)
      .map((c) => ({ id: c.id, name: c.name }));

    const channels = Array.from(channelsCol.values())
      .filter(
        (c): c is NonNullable<typeof c> =>
          Boolean(
            c && (c.type === ChannelType.GuildText || c.type === ChannelType.GuildAnnouncement)
          )
      )
      .sort((a, b) => a.rawPosition - b.rawPosition)
      .map((c) => ({ id: c.id, name: c.name, parentName: c.parent?.name || null }));

    const voiceChannels = Array.from(channelsCol.values())
      .filter(
        (c): c is NonNullable<typeof c> =>
          Boolean(c && (c.type === ChannelType.GuildVoice || c.type === ChannelType.GuildStageVoice))
      )
      .sort((a, b) => a.rawPosition - b.rawPosition)
      .map((c) => ({
        id: c.id,
        name: c.name,
        memberCount: 'members' in c ? c.members.filter((m) => !m.user.bot).size : 0,
      }));

    return { roles, channels, categories, voiceChannels };
  } catch {
    return { roles: [], channels: [], categories: [], voiceChannels: [] };
  }
}

export async function snapshotVoiceMeetingAttendees(
  client: Client,
  voiceChannelId: string
): Promise<{
  channelName: string;
  attendees: Array<{
    discord_user_id: string;
    username: string;
    display_name: string;
    division: string;
    status: 'hadir' | 'izin' | 'alpha';
  }>;
}> {
  if (!client.isReady() || !config.guildId) {
    throw new Error('Bot Discord belum terhubung.');
  }
  const guild = await client.guilds.fetch(config.guildId);
  const ch = await guild.channels.fetch(voiceChannelId);
  if (
    !ch ||
    (ch.type !== ChannelType.GuildVoice && ch.type !== ChannelType.GuildStageVoice)
  ) {
    throw new Error('Channel tujuan harus berupa Voice/Stage Channel.');
  }

  const presentIds = new Set<string>();
  for (const m of ch.members.values()) {
    if (!m.user.bot) presentIds.add(m.id);
  }

  const profiles = listStaffProfiles();
  const attendees = profiles.map((p) => {
    let status: 'hadir' | 'izin' | 'alpha' = 'alpha';
    if (presentIds.has(p.discord_user_id)) status = 'hadir';
    else if (p.is_on_leave === 1) status = 'izin';
    return {
      discord_user_id: p.discord_user_id,
      username: p.username,
      display_name: p.display_name,
      division: p.division,
      status,
    };
  });

  return { channelName: ch.name, attendees };
}

