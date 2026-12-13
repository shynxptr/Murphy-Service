import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  Client,
  EmbedBuilder,
  Guild,
  GuildMember,
  Interaction,
  Message,
  ModalBuilder,
  PermissionFlagsBits,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
  UserSelectMenuBuilder,
} from 'discord.js';
import {
  createModCase,
  createModStaffEval,
  getActiveModPointsForUser,
  getCustomRoleSettings,
  getModCaseById,
  getModToolsSettings,
  getStaffTrackerSettings,
  listDueTempBans,
  updateModCase,
} from './db.js';
import {
  formatAppealApprovedDm,
  formatMemberDmNotice,
  formatNativeReason,
  formatPublicWarningText,
  getActionLabel,
  getPointTierInfo,
  getRuleByCode,
  getRulesByBab,
  getStaffRuleByCode,
  MOD_BABS,
  STAFF_INTERNAL_RULES,
  type ModActionType,
} from './modRules.js';
import type { ModCaseRecord } from './types.js';

export function isModAllowed(member: GuildMember): boolean {
  if (
    member.permissions.has(PermissionFlagsBits.Administrator) ||
    member.permissions.has(PermissionFlagsBits.ManageGuild)
  ) {
    return true;
  }
  const cfg = getModToolsSettings();
  const tracker = getStaffTrackerSettings();
  const allowedIds = new Set<string>([
    ...cfg.modRoleIds,
    ...cfg.approverRoleIds,
    ...(tracker.modRoleId ? [tracker.modRoleId] : []),
  ]);
  return member.roles.cache.some((r) => allowedIds.has(r.id));
}

export function isApproverAllowed(member: GuildMember): boolean {
  if (
    member.guild.ownerId === member.id ||
    member.permissions.has(PermissionFlagsBits.Administrator)
  ) {
    return true;
  }
  const cfg = getModToolsSettings();
  return member.roles.cache.some((r) => cfg.approverRoleIds.includes(r.id));
}

function isProtectedTarget(targetMember: GuildMember | null): { protected: boolean; reason: string } {
  if (!targetMember) return { protected: false, reason: '' };
  const modCfg = getModToolsSettings();
  const customCfg = getCustomRoleSettings();
  const trackerCfg = getStaffTrackerSettings();

  if (targetMember.roles.cache.some((r) => customCfg.donorRoleIds.includes(r.id))) {
    return { protected: true, reason: 'Target pemegang Role Donatur' };
  }
  const staffIds = new Set<string>([
    ...modCfg.modRoleIds,
    ...modCfg.approverRoleIds,
    ...modCfg.protectedRoleIds,
    ...trackerCfg.seasonalStaffRoleIds,
    ...(trackerCfg.modRoleId ? [trackerCfg.modRoleId] : []),
    ...(trackerCfg.prRoleId ? [trackerCfg.prRoleId] : []),
  ]);
  if (targetMember.roles.cache.some((r) => staffIds.has(r.id))) {
    return { protected: true, reason: 'Target bagian dari Staff / Role Terlindungi' };
  }
  return { protected: false, reason: '' };
}

function getLogChannelId(): string {
  const modCfg = getModToolsSettings();
  if (modCfg.modLogChannelId) return modCfg.modLogChannelId;
  return getStaffTrackerSettings().modLogChannelId || '';
}

function getApprovalChannelId(): string {
  const modCfg = getModToolsSettings();
  return modCfg.approvalChannelId || getLogChannelId();
}

export function buildModPanelPayload() {
  const embed = new EmbedBuilder()
    .setColor(0x6366f1)
    .setTitle('⚖️ MURPHY MODERATION PANEL')
    .setDescription(
      [
        'Panel resmi penindakan **Moderator Guide Book — Murphy Official Discord Server**.',
        'Semua aksi berjalan secara privat (*ephemeral*), menghitung akumulasi poin otomatis, mengirim DM template resmi, dan mencatat log ke `#moderator-logs`.',
        '',
        '📌 **Akumulasi Poin & Reset:**',
        '• `1 Poin` → Warning *(Reset 30 hari)*',
        '• `2 Poin` → Timeout 1 Jam *(Reset 30 hari)*',
        '• `3 Poin` → Timeout 24 Jam *(Reset 60 hari)*',
        '• `4 Poin` → Kick *(Permanen)*',
        '• `5 Poin` → Temp Ban 7–14 Hari *(Permanen, Auto-Unban)*',
        '• `6 Poin` → Permanent Ban *(Permanen • Two-Key Approval)*',
      ].join('\n')
    )
    .setFooter({ text: 'Prinsip: Merangkul Sebelum Menghukum • Wajib Bukti (No Proof, No Action)' })
    .setTimestamp();

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId('mt_btn_action')
      .setLabel('Tindak Member')
      .setEmoji('⚖️')
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId('mt_btn_check')
      .setLabel('Cek Poin & Riwayat')
      .setEmoji('🔍')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('mt_btn_appeal')
      .setLabel('Banding / Cabut Poin')
      .setEmoji('🕊️')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId('mt_btn_staff_eval')
      .setLabel('Evaluasi Staff (Bab V)')
      .setEmoji('🛡️')
      .setStyle(ButtonStyle.Secondary)
  );

  return { embeds: [embed], components: [row] };
}

export async function handleModPanelPrefixCommand(message: Message): Promise<boolean> {
  if (!message.guild || !message.member) return false;
  const content = message.content.trim();
  const cmd = content.split(/\s+/)[0]?.toLowerCase();
  if (cmd !== '!modpanel' && cmd !== '!mod') return false;

  const cfg = getModToolsSettings();
  if (!cfg.enabled) {
    await message.reply('⚠️ Fitur Mod Tools sedang dinonaktifkan oleh Owner.');
    return true;
  }

  if (!isModAllowed(message.member)) {
    await message.reply('⛔ Hanya Tim Moderator / Koordinator / Admin yang dapat membuka `!modpanel`.');
    return true;
  }

  await message.reply(buildModPanelPayload());
  return true;
}

export async function executeModCaseOnDiscord(
  guild: Guild,
  modCase: ModCaseRecord,
  channelIdForPublicWarn?: string
): Promise<{ dmSent: boolean; discordActionNote: string; logMessageId: string | null }> {
  const actionLabel = getActionLabel(modCase.action_type);
  const tier = getPointTierInfo(
    modCase.total_points_after,
    modCase.action_type === 'temp_ban_14d' ? 14 : 7
  );
  const nativeReason = formatNativeReason({
    pasalLabel: modCase.pasal_label,
    points: modCase.points,
    actionLabel,
    reason: modCase.reason,
    moderatorUsername: modCase.moderator_username,
  });

  // 1. Send official DM Notice BEFORE kick/ban so the user still shares a mutual guild
  let dmSent = false;
  try {
    const targetUser = await guild.client.users.fetch(modCase.target_discord_id);
    const dmText = formatMemberDmNotice({
      targetDiscordId: modCase.target_discord_id,
      pasalLabel: modCase.pasal_label,
      categoryLabel: tier.categoryLabel,
      reason: modCase.reason,
      pointsAdded: modCase.points,
      totalPointsAfter: modCase.total_points_after,
      actionLabel,
      resetLabel: tier.resetLabel,
    });
    await targetUser.send(dmText);
    dmSent = true;
  } catch {
    dmSent = false;
  }

  // 2. Execute Native Discord Action (gracefully handle role hierarchy / Admin / Owner 50013)
  let discordActionNote = 'Warning tercatat (tanpa timeout/kick/ban).';
  const targetMember = await guild.members.fetch(modCase.target_discord_id).catch(() => null);

  try {
    if (modCase.action_type === 'timeout_1h' || modCase.action_type === 'timeout_24h') {
      const ms = modCase.action_type === 'timeout_1h' ? 60 * 60 * 1000 : 24 * 60 * 60 * 1000;
      if (targetMember) {
        await targetMember.timeout(ms, nativeReason);
        discordActionNote = `Timeout ${modCase.action_type === 'timeout_1h' ? '1 Jam' : '24 Jam'} diterapkan.`;
      } else {
        discordActionNote = 'Member tidak berada di server (timeout dilewati, poin tetap dicatat).';
      }
    } else if (modCase.action_type === 'kick') {
      if (targetMember) {
        await targetMember.kick(nativeReason);
        discordActionNote = 'Member berhasil di-Kick dari server.';
      } else {
        discordActionNote = 'Member sudah tidak berada di server.';
      }
    } else if (
      modCase.action_type === 'temp_ban_7d' ||
      modCase.action_type === 'temp_ban_14d' ||
      modCase.action_type === 'perm_ban'
    ) {
      await guild.members.ban(modCase.target_discord_id, { reason: nativeReason });
      discordActionNote =
        modCase.action_type === 'perm_ban'
          ? 'Permanent Ban berhasil diterapkan.'
          : `Temporary Ban (${modCase.action_type === 'temp_ban_14d' ? '14' : '7'} Hari) diterapkan (Auto-Unban aktif).`;
    }
  } catch (err: unknown) {
    const code = (err as { code?: number })?.code;
    if (code === 50013) {
      discordActionNote =
        '⚠️ Gagal eksekusi di Discord (`Missing Permissions` — target adalah Server Owner, Administrator, atau role-nya di atas Bot). Poin tetap dicatat.';
    } else {
      discordActionNote = `⚠️ Gagal eksekusi di Discord (${err instanceof Error ? err.message : 'Error'}). Poin tetap dicatat.`;
    }
  }

  // 3. Optional Public Warning template (1 Poin)
  if (modCase.send_public_warning === 1 && channelIdForPublicWarn) {
    try {
      const ch = await guild.channels.fetch(channelIdForPublicWarn);
      if (ch && ch.isTextBased() && 'send' in ch) {
        await ch.send(formatPublicWarningText(modCase.target_discord_id, modCase.pasal_label));
      }
    } catch {
      // ignore channel send errors
    }
  }

  // 4. Send Official Internal Log to #moderator-logs
  let logMessageId: string | null = null;
  const logChId = getLogChannelId();
  if (logChId) {
    try {
      const ch = await guild.channels.fetch(logChId);
      if (ch && ch.isTextBased() && 'send' in ch) {
        const logEmbed = new EmbedBuilder()
          .setColor(
            modCase.action_type === 'perm_ban' || modCase.action_type.startsWith('temp_ban')
              ? 0xef4444
              : modCase.action_type === 'kick'
              ? 0xf97316
              : modCase.action_type.startsWith('timeout')
              ? 0xf59e0b
              : 0x3b82f6
          )
          .setTitle(`📋 LOG PENINDAKAN MODERATOR — Kasus #${modCase.id}`)
          .setDescription(
            [
              `• **Pelaku:** <@${modCase.target_discord_id}> (\`${modCase.target_username}\` | \`${modCase.target_discord_id}\`)`,
              `• **Rujukan:** ${modCase.pasal_label}`,
              `• **Poin & Hukuman:** +${modCase.points} Poin → **${actionLabel}** (Total Aktif: **${Math.min(6, modCase.total_points_after)}/6 Poin**)`,
              `• **Masa Reset:** ${tier.resetLabel}${modCase.unban_at ? ` • Auto-Unban: <t:${Math.floor(new Date(modCase.unban_at).getTime() / 1000)}:F>` : ''}`,
              `• **Kronologi Singkat:** ${modCase.reason}`,
              `• **Moderator Eksekutor:** <@${modCase.moderator_discord_id}>${modCase.approved_by ? ` (Disetujui: ${modCase.approved_by})` : ''}`,
              `• **Bukti:** ${modCase.evidence}`,
              `• **Notif DM:** ${dmSent ? '✅ Terkirim' : '⚠️ DM Tertutup'}`,
            ].join('\n')
          )
          .setFooter({ text: `Native Reason: ${nativeReason.slice(0, 120)}` })
          .setTimestamp();

        const sent = await ch.send({ embeds: [logEmbed] });
        logMessageId = sent.id;
        updateModCase(modCase.id, { log_message_id: sent.id });
      }
    } catch (err) {
      console.error('[ModTools] Gagal kirim log ke #moderator-logs:', err);
    }
  }

  return { dmSent, discordActionNote, logMessageId };
}

export async function revokeModCaseAndNotify(
  guild: Guild,
  caseId: number,
  revokedBy: string,
  revokeReason = 'Banding disetujui Koordinator Moderator'
): Promise<ModCaseRecord | null> {
  const existing = getModCaseById(caseId);
  if (!existing || existing.status !== 'active') return null;

  const updated = updateModCase(caseId, {
    status: 'revoked',
    revoked_by: revokedBy,
    revoke_reason: revokeReason,
  })!;

  // Remove timeout or unban if applicable
  if (existing.action_type === 'timeout_1h' || existing.action_type === 'timeout_24h') {
    const member = await guild.members.fetch(existing.target_discord_id).catch(() => null);
    if (member && member.isCommunicationDisabled()) {
      await member.timeout(null, `Banding diterima oleh ${revokedBy}`).catch(() => {});
    }
  } else if (
    existing.action_type === 'temp_ban_7d' ||
    existing.action_type === 'temp_ban_14d' ||
    existing.action_type === 'perm_ban'
  ) {
    await guild.members.unban(existing.target_discord_id, `Banding diterima oleh ${revokedBy}`).catch(() => {});
    updateModCase(caseId, { unbanned: 1 });
  }

  // Send official Banding Diterima DM
  try {
    const user = await guild.client.users.fetch(existing.target_discord_id);
    await user.send(formatAppealApprovedDm(existing.target_discord_id, existing.pasal_label));
  } catch {
    // DM blocked
  }

  // Log revocation
  const logChId = getLogChannelId();
  if (logChId) {
    try {
      const ch = await guild.channels.fetch(logChId);
      if (ch && ch.isTextBased() && 'send' in ch) {
        await ch.send({
          embeds: [
            new EmbedBuilder()
              .setColor(0x10b981)
              .setTitle(`🕊️ BANDING DITERIMA / POIN DICABUT — Kasus #${existing.id}`)
              .setDescription(
                `• **Member:** <@${existing.target_discord_id}> (\`${existing.target_discord_id}\`)\n• **Kasus Dicabut:** ${existing.pasal_label} (+${existing.points} Poin)\n• **Alasan:** ${revokeReason}\n• **Diproses Oleh:** ${revokedBy}`
              )
              .setTimestamp(),
          ],
        });
      }
    } catch {
      // ignore
    }
  }

  return updated;
}

export async function handleModToolsInteraction(interaction: Interaction): Promise<boolean> {
  if (!('customId' in interaction) || !interaction.customId.startsWith('mt_')) {
    return false;
  }
  if (!interaction.guild || !interaction.member) {
    return false;
  }

  const member =
    interaction.member instanceof GuildMember
      ? interaction.member
      : await interaction.guild.members.fetch(interaction.user.id).catch(() => null);

  if (!member || !isModAllowed(member)) {
    if (interaction.isRepliable()) {
      await interaction.reply({
        content: '⛔ Kamu tidak memiliki izin Role Moderator untuk menggunakan panel ini.',
        ephemeral: true,
      });
    }
    return true;
  }

  const cid = interaction.customId;

  // 1. Panel Buttons
  if (interaction.isButton()) {
    if (cid === 'mt_btn_action') {
      const row = new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(
        new UserSelectMenuBuilder()
          .setCustomId('mt_pick_target')
          .setPlaceholder('Pilih member yang akan ditindak...')
          .setMinValues(1)
          .setMaxValues(1)
      );
      await interaction.reply({
        content: '⚖️ **Step 1/4:** Pilih member target penindakan:',
        components: [row],
        ephemeral: true,
      });
      return true;
    }

    if (cid === 'mt_btn_check') {
      const row = new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(
        new UserSelectMenuBuilder()
          .setCustomId('mt_check_target')
          .setPlaceholder('Pilih member untuk cek poin & riwayat...')
          .setMinValues(1)
          .setMaxValues(1)
      );
      await interaction.reply({
        content: '🔍 Pilih member yang ingin dicek total poin aktif & riwayat kasusnya:',
        components: [row],
        ephemeral: true,
      });
      return true;
    }

    if (cid === 'mt_btn_appeal') {
      if (!isApproverAllowed(member)) {
        await interaction.reply({
          content: '⛔ Banding / pencabutan poin hanya dapat dilakukan oleh **Koordinator Moderator / Owner**.',
          ephemeral: true,
        });
        return true;
      }
      const row = new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(
        new UserSelectMenuBuilder()
          .setCustomId('mt_appeal_target')
          .setPlaceholder('Pilih member yang bandingnya diterima...')
          .setMinValues(1)
          .setMaxValues(1)
      );
      await interaction.reply({
        content: '🕊️ Pilih member yang kasus/poinnya akan dicabut:',
        components: [row],
        ephemeral: true,
      });
      return true;
    }

    if (cid === 'mt_btn_staff_eval') {
      if (!isApproverAllowed(member)) {
        await interaction.reply({
          content: '⛔ Evaluasi Internal Staff (Bab V Pasal 14–16) hanya dapat dilakukan oleh **Koordinator Moderator / Owner**.',
          ephemeral: true,
        });
        return true;
      }
      const row = new ActionRowBuilder<UserSelectMenuBuilder>().addComponents(
        new UserSelectMenuBuilder()
          .setCustomId('mt_eval_target')
          .setPlaceholder('Pilih staff yang dievaluasi...')
          .setMinValues(1)
          .setMaxValues(1)
      );
      await interaction.reply({
        content: '🛡️ **Bab V — Evaluasi Internal Staff:** Pilih staff yang terkait:',
        components: [row],
        ephemeral: true,
      });
      return true;
    }

    // Two-Key Approval Buttons (Pasal 17)
    if (cid.startsWith('mt_approve:') || cid.startsWith('mt_reject:')) {
      const isApprove = cid.startsWith('mt_approve:');
      const caseId = Number(cid.split(':')[1]);
      if (!isApproverAllowed(member)) {
        await interaction.reply({
          content: '⛔ Hanya **Koordinator Moderator / Owner** yang berwenang melakukan Two-Key Approval (Pasal 17).',
          ephemeral: true,
        });
        return true;
      }

      const modCase = getModCaseById(caseId);
      if (!modCase || modCase.status !== 'pending_approval') {
        await interaction.reply({
          content: '⚠️ Kasus ini sudah diproses sebelumnya.',
          ephemeral: true,
        });
        return true;
      }

      if (
        isApprove &&
        modCase.moderator_discord_id === interaction.user.id &&
        interaction.guild.ownerId !== interaction.user.id
      ) {
        await interaction.reply({
          content: '⛔ **Pasal 17 (Two-Key Approval):** Persetujuan harus dilakukan oleh Koordinator/Owner **yang berbeda** dari pengaju.',
          ephemeral: true,
        });
        return true;
      }

      await interaction.deferReply({ ephemeral: true });

      if (!isApprove) {
        updateModCase(caseId, { status: 'rejected', approved_by: `Ditolak oleh ${interaction.user.username}` });
        await interaction.message.edit({
          components: [],
          embeds: [
            EmbedBuilder.from(interaction.message.embeds[0])
              .setColor(0x64748b)
              .setFooter({ text: `❌ Ditolak oleh ${interaction.user.username}` }),
          ],
        }).catch(() => {});
        await interaction.editReply(`❌ Permintaan penindakan Kasus #${caseId} telah **ditolak**.`);
        return true;
      }

      // Approve & Execute!
      const approved = updateModCase(caseId, {
        status: 'active',
        approved_by: interaction.user.username,
      })!;
      const result = await executeModCaseOnDiscord(interaction.guild, approved);
      await interaction.message.edit({
        components: [],
        embeds: [
          EmbedBuilder.from(interaction.message.embeds[0])
            .setColor(0x10b981)
            .setFooter({ text: `✅ Disetujui & Dieksekusi oleh ${interaction.user.username}` }),
        ],
      }).catch(() => {});

      await interaction.editReply(
        `✅ Kasus #${caseId} **disetujui & dieksekusi**!\n• ${result.discordActionNote}\n• DM Member: ${result.dmSent ? 'Terkirim' : 'Gagal (DM tertutup)'}`
      );
      return true;
    }
  }

  // 2. User Select Menus
  if (interaction.isUserSelectMenu()) {
    const targetId = interaction.values[0];
    const targetUser = await interaction.client.users.fetch(targetId).catch(() => null);
    const targetMember = await interaction.guild.members.fetch(targetId).catch(() => null);

    if (cid === 'mt_pick_target') {
      const { totalPoints, activeCases } = getActiveModPointsForUser(targetId);
      const prot = isProtectedTarget(targetMember);

      const babMenu = new StringSelectMenuBuilder()
        .setCustomId(`mt_pick_bab:${targetId}`)
        .setPlaceholder('Pilih Bab Pelanggaran (Guide Book Murphy)...')
        .addOptions(
          MOD_BABS.map((b) => ({
            label: b.label,
            description: b.description.slice(0, 100),
            value: b.id,
          }))
        );

      await interaction.update({
        content: [
          `⚖️ **Step 2/4 — Target:** <@${targetId}> (\`${targetUser?.username || targetId}\`)`,
          `📊 **Poin Aktif Saat Ini:** **${totalPoints}/6 Poin** (${activeCases.length} kasus aktif)`,
          prot.protected ? `🛡️ **Info Pasal 17:** ${prot.reason} *(memerlukan Two-Key Approval)*` : '',
          '',
          'Pilih **Bab Pelanggaran** di bawah ini:',
        ]
          .filter(Boolean)
          .join('\n'),
        components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(babMenu)],
      });
      return true;
    }

    if (cid === 'mt_check_target') {
      const { totalPoints, activeCases } = getActiveModPointsForUser(targetId);
      const embed = new EmbedBuilder()
        .setColor(totalPoints >= 4 ? 0xef4444 : totalPoints >= 2 ? 0xf59e0b : 0x10b981)
        .setTitle(`🔍 Riwayat Poin Moderasi — ${targetUser?.username || targetId}`)
        .setDescription(
          activeCases.length === 0
            ? `✅ <@${targetId}> bersih! **0/6 Poin Aktif**.`
            : `Total Poin Aktif: **${totalPoints}/6 Poin**\n\n` +
                activeCases
                  .slice(0, 8)
                  .map(
                    (c) =>
                      `• **#${c.id}** ${c.pasal_label} (**+${c.points} Poin** • ${getActionLabel(c.action_type)})\n  ↳ ${c.reason.slice(0, 90)} *(Reset: ${c.reset_at ? `<t:${Math.floor(new Date(c.reset_at).getTime() / 1000)}:D>` : 'Permanen'})*`
                  )
                  .join('\n')
        )
        .setTimestamp();

      await interaction.update({ content: '', embeds: [embed], components: [] });
      return true;
    }

    if (cid === 'mt_appeal_target') {
      const { activeCases } = getActiveModPointsForUser(targetId);
      if (activeCases.length === 0) {
        await interaction.update({
          content: `✅ <@${targetId}> tidak memiliki poin/kasus aktif yang perlu dicabut.`,
          components: [],
        });
        return true;
      }

      const menu = new StringSelectMenuBuilder()
        .setCustomId(`mt_appeal_revoke:${targetId}`)
        .setPlaceholder('Pilih kasus yang akan dicabut (Banding Diterima)...')
        .addOptions(
          activeCases.slice(0, 25).map((c) => ({
            label: `#${c.id} • ${c.pasal_label} (+${c.points} Poin)`.slice(0, 100),
            description: `${getActionLabel(c.action_type)} — ${c.reason}`.slice(0, 100),
            value: String(c.id),
          }))
        );

      await interaction.update({
        content: `🕊️ Pilih kasus aktif milik <@${targetId}> yang bandingnya diterima:`,
        components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)],
      });
      return true;
    }

    if (cid === 'mt_eval_target') {
      const menu = new StringSelectMenuBuilder()
        .setCustomId(`mt_eval_rule:${targetId}`)
        .setPlaceholder('Pilih Pasal Internal Staff (Bab V)...')
        .addOptions(
          STAFF_INTERNAL_RULES.map((r) => ({
            label: r.title.slice(0, 100),
            description: r.summary.slice(0, 100),
            value: r.code,
          }))
        );

      await interaction.update({
        content: `🛡️ **Evaluasi Staff:** <@${targetId}> — Pilih dasar Pasal Bab V:`,
        components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)],
      });
      return true;
    }
  }

  // 3. String Select Menus
  if (interaction.isStringSelectMenu()) {
    if (cid.startsWith('mt_pick_bab:')) {
      const targetId = cid.split(':')[1];
      const bab = interaction.values[0] as 'I' | 'II' | 'III' | 'IV';
      const rules = getRulesByBab(bab);

      const ruleMenu = new StringSelectMenuBuilder()
        .setCustomId(`mt_pick_rule:${targetId}`)
        .setPlaceholder(`Pilih Pasal & Ayat di Bab ${bab}...`)
        .addOptions(
          rules.map((r) => ({
            label: r.shortLabel.slice(0, 100),
            description: r.summary.slice(0, 100),
            value: r.code,
          }))
        );

      await interaction.update({
        content: `⚖️ **Step 3/4 — Bab ${bab}** untuk <@${targetId}>\nPilih **Pasal & Ayat** pelanggaran:`,
        components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(ruleMenu)],
      });
      return true;
    }

    if (cid.startsWith('mt_pick_rule:')) {
      const targetId = cid.split(':')[1];
      const ruleCode = interaction.values[0];
      const rule = getRuleByCode(ruleCode);
      if (!rule) return true;

      const { totalPoints } = getActiveModPointsForUser(targetId);

      // Build point/action options respecting automatic point accumulation!
      const options: Array<{ label: string; description: string; value: string }> = [];
      for (const pts of rule.pointsOptions) {
        const afterTotal = totalPoints + pts;
        if (afterTotal === 5) {
          options.push({
            label: `+${pts} Poin → Temp Ban 7 Hari (Total: 5/6)`.slice(0, 100),
            description: `Akumulasi ${totalPoints} + ${pts} = 5 Poin (Reset Permanen, Auto-Unban 7 Hari)`,
            value: `${pts}:temp_ban_7d`,
          });
          options.push({
            label: `+${pts} Poin → Temp Ban 14 Hari (Total: 5/6)`.slice(0, 100),
            description: `Akumulasi ${totalPoints} + ${pts} = 5 Poin (Reset Permanen, Auto-Unban 14 Hari)`,
            value: `${pts}:temp_ban_14d`,
          });
        } else {
          const tier = getPointTierInfo(afterTotal);
          options.push({
            label: `+${pts} Poin → ${tier.actionLabel} (Total: ${Math.min(6, afterTotal)}/6)`.slice(0, 100),
            description: `Akumulasi ${totalPoints} + ${pts} = ${afterTotal} Poin • Reset: ${tier.resetLabel}`.slice(0, 100),
            value: `${pts}:${tier.actionType}`,
          });
        }
      }

      const actionMenu = new StringSelectMenuBuilder()
        .setCustomId(`mt_pick_action:${targetId}:${ruleCode}`)
        .setPlaceholder('Pilih Poin & Hukuman untuk lanjut isi Bukti...')
        .addOptions(options);

      await interaction.update({
        content: [
          `⚖️ **Step 4/4 — ${rule.babLabel}** (${rule.pasalTitle})`,
          `> ${rule.summary}`,
          rule.extraNote ? `📝 **Catatan Tambahan Pasal:** ${rule.extraNote}` : '',
          `📊 Poin aktif <@${targetId}> saat ini: **${totalPoints}/6 Poin**`,
          '',
          'Pilih **Poin & Sanksi** di bawah untuk membuka form Kronologi & Bukti:',
        ]
          .filter(Boolean)
          .join('\n'),
        components: [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(actionMenu)],
      });
      return true;
    }

    if (cid.startsWith('mt_pick_action:')) {
      const [, targetId, ruleCode] = cid.split(':');
      const [ptsStr, actionType] = interaction.values[0].split(':');
      const rule = getRuleByCode(ruleCode);

      const modal = new ModalBuilder()
        .setCustomId(`mt_modal_exec:${targetId}:${ruleCode}:${ptsStr}:${actionType}`)
        .setTitle(`${rule?.babLabel || 'Penindakan'} (+${ptsStr} Poin)`.slice(0, 45));

      const reasonInput = new TextInputBuilder()
        .setCustomId('reason')
        .setLabel('Kronologi & Lokasi Kanal (Wajib)')
        .setPlaceholder('Contoh: Melakukan VC stalking di #Voice-Lounge meski sudah ditegur')
        .setStyle(TextInputStyle.Paragraph)
        .setRequired(true)
        .setMaxLength(400);

      const evidenceInput = new TextInputBuilder()
        .setCustomId('evidence')
        .setLabel('Link Bukti / Screenshot (Wajib)')
        .setPlaceholder('Tempel link pesan Discord atau link gambar screenshot bukti...')
        .setStyle(TextInputStyle.Short)
        .setRequired(true)
        .setMaxLength(300);

      const publicWarnInput = new TextInputBuilder()
        .setCustomId('public_warn')
        .setLabel('Kirim Teguran Publik di Sini? (ya/tidak)')
        .setPlaceholder('Isi "ya" jika ingin bot kirim template teguran publik di channel ini')
        .setValue(actionType === 'warning' ? 'ya' : 'tidak')
        .setStyle(TextInputStyle.Short)
        .setRequired(false)
        .setMaxLength(10);

      modal.addComponents(
        new ActionRowBuilder<TextInputBuilder>().addComponents(reasonInput),
        new ActionRowBuilder<TextInputBuilder>().addComponents(evidenceInput),
        new ActionRowBuilder<TextInputBuilder>().addComponents(publicWarnInput)
      );

      await interaction.showModal(modal);
      return true;
    }

    if (cid.startsWith('mt_appeal_revoke:')) {
      const caseId = Number(interaction.values[0]);
      await interaction.deferUpdate();
      const revoked = await revokeModCaseAndNotify(
        interaction.guild,
        caseId,
        interaction.user.username
      );
      if (!revoked) {
        await interaction.editReply({
          content: '⚠️ Kasus tidak ditemukan atau sudah dicabut sebelumnya.',
          components: [],
        });
        return true;
      }
      await interaction.editReply({
        content: `✅ **Banding Diterima!** Kasus **#${caseId}** (${revoked.pasal_label}, +${revoked.points} Poin) milik <@${revoked.target_discord_id}> telah dicabut & DM resmi telah dikirim.`,
        components: [],
      });
      return true;
    }

    if (cid.startsWith('mt_eval_rule:')) {
      const staffId = cid.split(':')[1];
      const ruleCode = interaction.values[0];
      const rule = getStaffRuleByCode(ruleCode);

      const modal = new ModalBuilder()
        .setCustomId(`mt_modal_eval:${staffId}:${ruleCode}`)
        .setTitle(`Evaluasi Staff — ${ruleCode}`.slice(0, 45));

      modal.addComponents(
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder()
            .setCustomId('division')
            .setLabel('Divisi Staff')
            .setPlaceholder('Contoh: Moderator / PR / Event / Media')
            .setStyle(TextInputStyle.Short)
            .setRequired(true)
            .setMaxLength(50)
        ),
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder()
            .setCustomId('description')
            .setLabel('Uraian Pelanggaran Wewenang / Etika')
            .setStyle(TextInputStyle.Paragraph)
            .setRequired(true)
            .setMaxLength(500)
        ),
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder()
            .setCustomId('sanction')
            .setLabel('Sanksi Diterapkan')
            .setValue(rule?.defaultSanction.slice(0, 100) || 'SP1 / Pembekuan Role')
            .setStyle(TextInputStyle.Short)
            .setRequired(true)
            .setMaxLength(120)
        ),
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder()
            .setCustomId('unilateral')
            .setLabel('Status Keputusan Sepihak (Jika Ada)')
            .setValue('Dibatalkan demi hukum & hak pihak terdampak dipulihkan')
            .setStyle(TextInputStyle.Short)
            .setRequired(false)
            .setMaxLength(150)
        )
      );

      await interaction.showModal(modal);
      return true;
    }
  }

  // 4. Modal Submissions
  if (interaction.isModalSubmit()) {
    if (cid.startsWith('mt_modal_exec:')) {
      const [, targetId, ruleCode, ptsStr, actionTypeRaw] = cid.split(':');
      const points = Number(ptsStr) || 1;
      const actionType = actionTypeRaw as ModActionType;
      const rule = getRuleByCode(ruleCode);
      if (!rule) return true;

      const reason = interaction.fields.getTextInputValue('reason').trim();
      const evidence = interaction.fields.getTextInputValue('evidence').trim();
      const publicWarnRaw = (interaction.fields.getTextInputValue('public_warn') || '')
        .trim()
        .toLowerCase();
      const sendPublicWarn = publicWarnRaw === 'ya' || publicWarnRaw === 'yes' || publicWarnRaw === 'y';

      await interaction.deferReply({ ephemeral: true });

      const targetUser = await interaction.client.users.fetch(targetId).catch(() => null);
      const targetMember = await interaction.guild.members.fetch(targetId).catch(() => null);
      const { totalPoints } = getActiveModPointsForUser(targetId);
      const totalAfter = totalPoints + points;
      const tier = getPointTierInfo(totalAfter, actionType === 'temp_ban_14d' ? 14 : 7);

      const resetAt = tier.resetDays
        ? new Date(Date.now() + tier.resetDays * 24 * 60 * 60 * 1000).toISOString()
        : null;
      const unbanAt =
        actionType === 'temp_ban_7d'
          ? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
          : actionType === 'temp_ban_14d'
          ? new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString()
          : null;

      // Check Two-Key Approval (Pasal 17)
      const modCfg = getModToolsSettings();
      const prot = isProtectedTarget(targetMember);
      const needsTwoKey =
        modCfg.requireTwoKeyApproval &&
        interaction.guild.ownerId !== interaction.user.id &&
        (actionType === 'perm_ban' || prot.protected);

      const channelName =
        interaction.channel && 'name' in interaction.channel
          ? String(interaction.channel.name || '')
          : '';

      const savedCase = createModCase({
        target_discord_id: targetId,
        target_username: targetUser?.username || targetId,
        moderator_discord_id: interaction.user.id,
        moderator_username: interaction.user.username,
        bab: rule.bab,
        pasal_code: rule.code,
        pasal_label: rule.babLabel,
        points,
        total_points_after: totalAfter,
        action_type: actionType,
        reason,
        evidence,
        channel_name: channelName,
        send_public_warning: sendPublicWarn,
        status: needsTwoKey ? 'pending_approval' : 'active',
        reset_at: resetAt,
        unban_at: unbanAt,
        approved_by: needsTwoKey ? null : interaction.user.username,
      });

      if (needsTwoKey) {
        const approvalChId = getApprovalChannelId();
        const reasonTag =
          actionType === 'perm_ban' && prot.protected
            ? `Permanent Ban + ${prot.reason}`
            : actionType === 'perm_ban'
            ? 'Permanent Ban (6 Poin)'
            : prot.reason;

        const approvalEmbed = new EmbedBuilder()
          .setColor(0xf59e0b)
          .setTitle(`🔐 TWO-KEY APPROVAL (PASAL 17) — Kasus #${savedCase.id}`)
          .setDescription(
            [
              `**Alasan Approval:** ${reasonTag}`,
              `• **Target:** <@${targetId}> (\`${savedCase.target_username}\` | \`${targetId}\`)`,
              `• **Rujukan:** ${rule.babLabel}`,
              `• **Poin & Sanksi:** +${points} Poin → **${getActionLabel(actionType)}** (Total: ${Math.min(6, totalAfter)}/6)`,
              `• **Kronologi:** ${reason}`,
              `• **Bukti:** ${evidence}`,
              `• **Diajukan Oleh:** <@${interaction.user.id}>`,
              '',
              `Silakan **Koordinator Moderator / Owner** meninjau bukti dan menekan tombol di bawah:`,
            ].join('\n')
          )
          .setTimestamp();

        const approvalRow = new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder()
            .setCustomId(`mt_approve:${savedCase.id}`)
            .setLabel('Setujui & Eksekusi')
            .setEmoji('✅')
            .setStyle(ButtonStyle.Success),
          new ButtonBuilder()
            .setCustomId(`mt_reject:${savedCase.id}`)
            .setLabel('Tolak')
            .setEmoji('❌')
            .setStyle(ButtonStyle.Danger)
        );

        let sentToCh = false;
        if (approvalChId) {
          const ch = await interaction.guild.channels.fetch(approvalChId).catch(() => null);
          if (ch && ch.isTextBased() && 'send' in ch) {
            await ch.send({ embeds: [approvalEmbed], components: [approvalRow] });
            sentToCh = true;
          }
        }

        await interaction.editReply(
          `🔐 **Kasus #${savedCase.id} masuk antrean Two-Key Approval (Pasal 17)** karena *${reasonTag}*.\n${
            sentToCh
              ? `Notifikasi persetujuan sudah dikirim ke <#${approvalChId}> untuk di-approve Koordinator Moderator / Owner.`
              : '⚠️ Channel `#moderator-logs` / Approval belum disetel — silakan set di Web Panel → Mod Tools agar tombol approval terkirim ke channel.'
          }`
        );
        return true;
      }

      // Direct execution!
      const result = await executeModCaseOnDiscord(
        interaction.guild,
        savedCase,
        sendPublicWarn ? interaction.channelId || undefined : undefined
      );

      await interaction.editReply(
        [
          `✅ **Penindakan Kasus #${savedCase.id} Berhasil!**`,
          `• **Target:** <@${targetId}> (${rule.babLabel})`,
          `• **Poin:** +${points} Poin → Total Aktif **${Math.min(6, totalAfter)}/6 Poin**`,
          `• **Eksekusi:** ${result.discordActionNote}`,
          `• **DM Resmi:** ${result.dmSent ? '✅ Terkirim' : '⚠️ DM tertutup'}`,
          `• **Log Internal:** ${result.logMessageId ? '✅ Tercatat di #moderator-logs' : '⚠️ Channel #moderator-logs belum disetel'}`,
        ].join('\n')
      );
      return true;
    }

    if (cid.startsWith('mt_modal_eval:')) {
      const [, staffId, ruleCode] = cid.split(':');
      const rule = getStaffRuleByCode(ruleCode);
      const division = interaction.fields.getTextInputValue('division').trim();
      const description = interaction.fields.getTextInputValue('description').trim();
      const sanction = interaction.fields.getTextInputValue('sanction').trim();
      const unilateral =
        interaction.fields.getTextInputValue('unilateral').trim() || 'Tidak ada keputusan sepihak';

      await interaction.deferReply({ ephemeral: true });
      const staffUser = await interaction.client.users.fetch(staffId).catch(() => null);

      const saved = createModStaffEval({
        staff_discord_id: staffId,
        staff_username: staffUser?.username || staffId,
        division,
        pasal_code: ruleCode,
        pasal_title: rule?.title || ruleCode,
        description,
        sanction,
        unilateral_status: unilateral,
        approved_by: interaction.user.username,
      });

      const logChId = getLogChannelId();
      if (logChId) {
        const ch = await interaction.guild.channels.fetch(logChId).catch(() => null);
        if (ch && ch.isTextBased() && 'send' in ch) {
          await ch.send({
            embeds: [
              new EmbedBuilder()
                .setColor(0x8b5cf6)
                .setTitle(`⚖️ CATATAN EVALUASI & PENINDAKAN INTERNAL STAFF — #${saved.id}`)
                .setDescription(
                  [
                    `• **Nama Staf & Divisi:** <@${staffId}> — Divisi **${division}**`,
                    `• **Dasar Pasal Internal:** ${saved.pasal_title}`,
                    `• **Uraian Pelanggaran:** ${description}`,
                    `• **Sanksi Diterapkan:** ${sanction}`,
                    `• **Status Keputusan Sepihak:** ${unilateral}`,
                    `• **Disetujui Oleh:** ${interaction.user.username} (Owner & Koordinator Divisi Moderator)`,
                  ].join('\n')
                )
                .setTimestamp(),
            ],
          });
        }
      }

      await interaction.editReply(
        `✅ Catatan Evaluasi Internal Staff **#${saved.id}** untuk <@${staffId}> berhasil disimpan & dicatat di log internal.`
      );
      return true;
    }
  }

  return false;
}

// Auto-Unban Scheduler for Temporary Bans (7–14 Hari)
let tempBanTimer: NodeJS.Timeout | null = null;

export function startModToolsSchedulers(client: Client, guildId: string): void {
  if (tempBanTimer) clearInterval(tempBanTimer);
  const runCheck = async () => {
    if (!guildId) return;
    const due = listDueTempBans();
    if (due.length === 0) return;
    const guild = await client.guilds.fetch(guildId).catch(() => null);
    if (!guild) return;

    const logChId = getLogChannelId();
    for (const c of due) {
      try {
        await guild.members.unban(
          c.target_discord_id,
          `Masa Temporary Ban Kasus #${c.id} (${c.pasal_label}) telah selesai.`
        );
      } catch {
        // Already unbanned manually
      }
      updateModCase(c.id, { unbanned: 1 });
      if (logChId) {
        const ch = await guild.channels.fetch(logChId).catch(() => null);
        if (ch && ch.isTextBased() && 'send' in ch) {
          await ch.send({
            embeds: [
              new EmbedBuilder()
                .setColor(0x10b981)
                .setTitle(`🔓 AUTO-UNBAN SELESAI — Kasus #${c.id}`)
                .setDescription(
                  `Masa Temporary Ban untuk <@${c.target_discord_id}> (\`${c.target_username}\`) telah berakhir dan akun telah di-unban otomatis.`
                )
                .setTimestamp(),
            ],
          }).catch(() => {});
        }
      }
    }
  };

  tempBanTimer = setInterval(() => {
    void runCheck().catch(() => {});
  }, 15 * 60 * 1000);
}
