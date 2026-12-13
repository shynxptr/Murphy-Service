import { Router } from 'express';
import { requireAuth, requireRole, type AuthenticatedRequest } from '../auth.js';
import { config } from '../config.js';
import { discordClient, isBotReady } from '../bot.js';
import {
  getModCaseById,
  getModToolsSettings,
  listModCases,
  listModStaffEvals,
  logAudit,
  saveModToolsSettings,
  updateModCase,
} from '../db.js';
import { executeModCaseOnDiscord, revokeModCaseAndNotify } from '../modTools.js';
import { listGuildRolesAndChannels } from '../staffTracker.js';
import type { ModToolsSettings } from '../types.js';

export const modToolsRouter = Router();
modToolsRouter.use(requireAuth);

modToolsRouter.get('/', async (req, res) => {
  const status = typeof req.query.status === 'string' ? req.query.status : 'all';
  const guildMeta = await listGuildRolesAndChannels(discordClient);
  res.json({
    settings: getModToolsSettings(),
    cases: listModCases({ status, limit: 150 }),
    staffEvals: listModStaffEvals(100),
    guildRoles: guildMeta.roles,
    guildChannels: guildMeta.channels,
  });
});

modToolsRouter.put('/settings', requireRole('superadmin'), (req: AuthenticatedRequest, res) => {
  const body = req.body as Partial<ModToolsSettings>;
  const current = getModToolsSettings();
  const updated = saveModToolsSettings({
    enabled: body.enabled !== undefined ? Boolean(body.enabled) : current.enabled,
    modRoleIds: Array.isArray(body.modRoleIds) ? body.modRoleIds.map(String).filter(Boolean) : current.modRoleIds,
    approverRoleIds: Array.isArray(body.approverRoleIds)
      ? body.approverRoleIds.map(String).filter(Boolean)
      : current.approverRoleIds,
    protectedRoleIds: Array.isArray(body.protectedRoleIds)
      ? body.protectedRoleIds.map(String).filter(Boolean)
      : current.protectedRoleIds,
    modLogChannelId:
      body.modLogChannelId !== undefined ? String(body.modLogChannelId).trim() : current.modLogChannelId,
    approvalChannelId:
      body.approvalChannelId !== undefined
        ? String(body.approvalChannelId).trim()
        : current.approvalChannelId,
    requireTwoKeyApproval:
      body.requireTwoKeyApproval !== undefined
        ? Boolean(body.requireTwoKeyApproval)
        : current.requireTwoKeyApproval,
  });

  logAudit({
    admin_username: req.user!.username,
    admin_name: req.user!.name,
    admin_role: req.user!.role,
    action: 'mod_tools_settings',
    target: 'Murphy Mod Tools (!modpanel)',
    details: `Aktif: ${updated.enabled}, ModRoles: ${updated.modRoleIds.length}, Approvers: ${updated.approverRoleIds.length}, TwoKey: ${updated.requireTwoKeyApproval}`,
  });

  res.json({ settings: updated });
});

modToolsRouter.post('/cases/:id/approve', requireRole('superadmin'), async (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const existing = getModCaseById(id);
  if (!existing || existing.status !== 'pending_approval') {
    res.status(404).json({ error: 'Kasus pending approval tidak ditemukan.' });
    return;
  }
  if (!isBotReady() || !config.guildId) {
    res.status(500).json({ error: 'Bot Discord belum online atau GUILD_ID belum diset.' });
    return;
  }

  try {
    const guild = await discordClient.guilds.fetch(config.guildId);
    const approved = updateModCase(id, {
      status: 'active',
      approved_by: `${req.user!.name} (Web)`,
    })!;
    const result = await executeModCaseOnDiscord(guild, approved);
    logAudit({
      admin_username: req.user!.username,
      admin_name: req.user!.name,
      admin_role: req.user!.role,
      action: 'mod_case_approve',
      target: `Kasus #${id} (${approved.target_username})`,
      details: `${approved.pasal_label} (+${approved.points} Poin) — ${result.discordActionNote}`,
    });
    res.json({ modCase: approved, result });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal eksekusi kasus.' });
  }
});

modToolsRouter.post('/cases/:id/reject', requireRole('superadmin'), (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const existing = getModCaseById(id);
  if (!existing || existing.status !== 'pending_approval') {
    res.status(404).json({ error: 'Kasus pending approval tidak ditemukan.' });
    return;
  }
  const updated = updateModCase(id, {
    status: 'rejected',
    approved_by: `Ditolak oleh ${req.user!.name} (Web)`,
  });
  logAudit({
    admin_username: req.user!.username,
    admin_name: req.user!.name,
    admin_role: req.user!.role,
    action: 'mod_case_reject',
    target: `Kasus #${id} (${existing.target_username})`,
    details: existing.pasal_label,
  });
  res.json({ modCase: updated });
});

modToolsRouter.post('/cases/:id/revoke', requireRole('superadmin'), async (req: AuthenticatedRequest, res) => {
  const id = Number(req.params.id);
  const reason = String(req.body.reason || 'Banding disetujui melalui Web Panel').trim();
  if (!isBotReady() || !config.guildId) {
    res.status(500).json({ error: 'Bot Discord belum online atau GUILD_ID belum diset.' });
    return;
  }

  try {
    const guild = await discordClient.guilds.fetch(config.guildId);
    const revoked = await revokeModCaseAndNotify(guild, id, `${req.user!.name} (Web)`, reason);
    if (!revoked) {
      res.status(404).json({ error: 'Kasus aktif tidak ditemukan.' });
      return;
    }
    logAudit({
      admin_username: req.user!.username,
      admin_name: req.user!.name,
      admin_role: req.user!.role,
      action: 'mod_case_revoke',
      target: `Kasus #${id} (${revoked.target_username})`,
      details: `${revoked.pasal_label} — ${reason}`,
    });
    res.json({ modCase: revoked });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Gagal mencabut poin.' });
  }
});
