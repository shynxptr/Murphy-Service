import { useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Gavel,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../api';
import type {
  AuthUser,
  ModCaseRecord,
  ModStaffEvalRecord,
  ModToolsSettings,
} from '../types';

interface Props {
  user: AuthUser;
}

const ACTION_LABELS: Record<ModCaseRecord['action_type'], { label: string; color: string }> = {
  warning: { label: 'Warning', color: 'bg-sky-500/20 text-sky-300' },
  timeout_1h: { label: 'Timeout 1 Jam', color: 'bg-amber-500/20 text-amber-300' },
  timeout_24h: { label: 'Timeout 24 Jam', color: 'bg-amber-500/25 text-amber-200' },
  kick: { label: 'Kick', color: 'bg-orange-500/20 text-orange-300' },
  temp_ban_7d: { label: 'Temp Ban 7 Hari', color: 'bg-red-500/20 text-red-300' },
  temp_ban_14d: { label: 'Temp Ban 14 Hari', color: 'bg-red-500/25 text-red-200' },
  perm_ban: { label: 'Permanent Ban', color: 'bg-rose-600/30 text-rose-200 font-semibold' },
};

export function ModToolsView({ user }: Props) {
  const [settings, setSettings] = useState<ModToolsSettings | null>(null);
  const [cases, setCases] = useState<ModCaseRecord[]>([]);
  const [staffEvals, setStaffEvals] = useState<ModStaffEvalRecord[]>([]);
  const [guildRoles, setGuildRoles] = useState<Array<{ id: string; name: string }>>([]);
  const [guildChannels, setGuildChannels] = useState<Array<{ id: string; name: string }>>([]);
  const [tab, setTab] = useState<'cases' | 'pending' | 'staff' | 'settings'>('cases');
  const [statusFilter, setStatusFilter] = useState('all');
  const [msg, setMsg] = useState('');
  const [loading, setLoading] = useState(false);

  const isSuperAdmin = user.role === 'superadmin';

  async function load() {
    setLoading(true);
    try {
      const res = await apiFetch<{
        settings: ModToolsSettings;
        cases: ModCaseRecord[];
        staffEvals: ModStaffEvalRecord[];
        guildRoles: Array<{ id: string; name: string }>;
        guildChannels: Array<{ id: string; name: string }>;
      }>(`/api/mod-tools?status=${encodeURIComponent(statusFilter)}`);
      setSettings(res.settings);
      setCases(res.cases);
      setStaffEvals(res.staffEvals);
      setGuildRoles(res.guildRoles || []);
      setGuildChannels(res.guildChannels || []);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, [statusFilter]);

  function flash(text: string) {
    setMsg(text);
    setTimeout(() => setMsg(''), 3500);
  }

  function toggleRole(field: 'modRoleIds' | 'approverRoleIds' | 'protectedRoleIds', roleId: string) {
    if (!settings || !isSuperAdmin) return;
    const arr = settings[field];
    setSettings({
      ...settings,
      [field]: arr.includes(roleId) ? arr.filter((id) => id !== roleId) : [...arr, roleId],
    });
  }

  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault();
    if (!settings) return;
    await apiFetch('/api/mod-tools/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    });
    flash('✅ Pengaturan Murphy Mod Tools (!modpanel) berhasil disimpan!');
  }

  async function handleApprove(c: ModCaseRecord) {
    if (!confirm(`Setujui & eksekusi Kasus #${c.id} (${c.pasal_label}) untuk ${c.target_username}?`)) return;
    await apiFetch(`/api/mod-tools/cases/${c.id}/approve`, { method: 'POST' });
    flash(`✅ Kasus #${c.id} disetujui & dieksekusi di Discord!`);
    await load();
  }

  async function handleReject(c: ModCaseRecord) {
    if (!confirm(`Tolak permintaan Kasus #${c.id} untuk ${c.target_username}?`)) return;
    await apiFetch(`/api/mod-tools/cases/${c.id}/reject`, { method: 'POST' });
    flash(`❌ Kasus #${c.id} ditolak.`);
    await load();
  }

  async function handleRevoke(c: ModCaseRecord) {
    const reason = prompt(
      `Alasan pencabutan poin / Banding Diterima untuk Kasus #${c.id} (${c.target_username}):`,
      'Banding diterima oleh Koordinator Moderator'
    );
    if (reason === null) return;
    await apiFetch(`/api/mod-tools/cases/${c.id}/revoke`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
    flash(`🕊️ Poin Kasus #${c.id} dicabut & DM Banding Diterima dikirim!`);
    await load();
  }

  const pendingCases = cases.filter((c) => c.status === 'pending_approval');

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <Gavel className="w-5 h-5 text-indigo-400" />
            Murphy Mod Tools (!modpanel)
          </h1>
          <p className="text-xs text-slate-400 mt-0.5">
            Ketik <code className="text-indigo-300">!modpanel</code> atau{' '}
            <code className="text-indigo-300">/modpanel</code> di Discord untuk panel interaktif Guide Book Bab I–V, akumulasi poin otomatis, &amp; Two-Key Approval Pasal 17.
          </p>
        </div>

        <button
          onClick={() => void load()}
          disabled={loading}
          className="flex items-center gap-1.5 text-xs px-3 py-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {msg && (
        <div className="px-3.5 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-xs text-emerald-200">
          {msg}
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5 bg-slate-900 p-1.5 rounded-xl border border-slate-800 text-xs">
        <button
          onClick={() => setTab('cases')}
          className={`px-3 py-1.5 rounded-lg cursor-pointer ${
            tab === 'cases' ? 'bg-indigo-600 text-white font-medium' : 'text-slate-400 hover:text-white'
          }`}
        >
          📋 Semua Kasus ({cases.length})
        </button>
        <button
          onClick={() => setTab('pending')}
          className={`px-3 py-1.5 rounded-lg cursor-pointer flex items-center gap-1.5 ${
            tab === 'pending' ? 'bg-amber-600 text-white font-medium' : 'text-slate-400 hover:text-white'
          }`}
        >
          🔐 Two-Key Approval
          {pendingCases.length > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-bold">
              {pendingCases.length}
            </span>
          )}
        </button>
        <button
          onClick={() => setTab('staff')}
          className={`px-3 py-1.5 rounded-lg cursor-pointer ${
            tab === 'staff' ? 'bg-purple-600 text-white font-medium' : 'text-slate-400 hover:text-white'
          }`}
        >
          🛡️ Evaluasi Staff Bab V ({staffEvals.length})
        </button>
        <button
          onClick={() => setTab('settings')}
          className={`px-3 py-1.5 rounded-lg cursor-pointer ${
            tab === 'settings' ? 'bg-slate-700 text-white font-medium' : 'text-slate-400 hover:text-white'
          }`}
        >
          ⚙️ Pengaturan Role &amp; Channel
        </button>
      </div>

      {/* TAB 1: ALL CASES */}
      {tab === 'cases' && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-xs">
            <span className="text-slate-400">Filter Status:</span>
            {(['all', 'active', 'pending_approval', 'revoked', 'rejected'] as const).map((st) => (
              <button
                key={st}
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1 rounded-lg border cursor-pointer ${
                  statusFilter === st
                    ? 'bg-indigo-600/20 border-indigo-500 text-indigo-200'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                }`}
              >
                {st === 'all'
                  ? 'Semua'
                  : st === 'active'
                  ? 'Aktif'
                  : st === 'pending_approval'
                  ? 'Pending Approval'
                  : st === 'revoked'
                  ? 'Dicabut (Banding)'
                  : 'Ditolak'}
              </button>
            ))}
          </div>

          <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-950/70 text-slate-400 uppercase text-[11px] border-b border-slate-800">
                <tr>
                  <th className="p-3">#ID / Target</th>
                  <th className="p-3">Pasal &amp; Poin</th>
                  <th className="p-3">Hukuman</th>
                  <th className="p-3">Kronologi &amp; Bukti</th>
                  <th className="p-3">Mod / Status</th>
                  {isSuperAdmin && <th className="p-3 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {cases.length === 0 && (
                  <tr>
                    <td colSpan={6} className="p-8 text-center text-slate-500">
                      Belum ada kasus moderasi tercatat. Gunakan <code>!modpanel</code> di Discord!
                    </td>
                  </tr>
                )}
                {cases.map((c) => {
                  const act = ACTION_LABELS[c.action_type] || ACTION_LABELS.warning;
                  return (
                    <tr key={c.id} className="hover:bg-slate-800/30">
                      <td className="p-3">
                        <div className="font-semibold text-white">
                          #{c.id} • {c.target_username || c.target_discord_id}
                        </div>
                        <div className="text-[10px] font-mono text-slate-500">
                          {c.target_discord_id}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {new Date(c.created_at + 'Z').toLocaleString('id-ID')}
                        </div>
                      </td>
                      <td className="p-3">
                        <div className="text-slate-200 font-medium">{c.pasal_label}</div>
                        <div className="text-[11px] text-amber-300">
                          +{c.points} Poin (Total: {Math.min(6, c.total_points_after)}/6)
                        </div>
                        <div className="text-[10px] text-slate-500">
                          Reset: {c.reset_at ? new Date(c.reset_at).toLocaleDateString('id-ID') : 'Permanen'}
                        </div>
                      </td>
                      <td className="p-3">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] ${act.color}`}>
                          {act.label}
                        </span>
                        {c.unban_at && (
                          <div className="text-[10px] text-slate-400 mt-1">
                            {c.unbanned
                              ? '🔓 Sudah Unban'
                              : `Auto-unban: ${new Date(c.unban_at).toLocaleDateString('id-ID')}`}
                          </div>
                        )}
                      </td>
                      <td className="p-3 max-w-xs">
                        <p className="text-slate-200 line-clamp-2">{c.reason}</p>
                        <p className="text-[10px] text-indigo-400 truncate mt-0.5">{c.evidence}</p>
                      </td>
                      <td className="p-3">
                        <div className="text-slate-300">@{c.moderator_username}</div>
                        <span
                          className={`inline-block mt-1 px-2 py-0.5 rounded text-[10px] ${
                            c.status === 'active'
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : c.status === 'pending_approval'
                              ? 'bg-amber-500/20 text-amber-300'
                              : c.status === 'revoked'
                              ? 'bg-sky-500/20 text-sky-300'
                              : 'bg-slate-700 text-slate-400'
                          }`}
                        >
                          {c.status === 'active'
                            ? 'Aktif'
                            : c.status === 'pending_approval'
                            ? 'Pending Two-Key'
                            : c.status === 'revoked'
                            ? `Dicabut (${c.revoked_by})`
                            : 'Ditolak'}
                        </span>
                      </td>
                      {isSuperAdmin && (
                        <td className="p-3 text-right">
                          {c.status === 'active' && (
                            <button
                              onClick={() => void handleRevoke(c)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-300 text-[11px] cursor-pointer"
                              title="Banding Diterima / Cabut Poin"
                            >
                              <RotateCcw className="w-3 h-3" />
                              Cabut
                            </button>
                          )}
                          {c.status === 'pending_approval' && (
                            <div className="flex justify-end gap-1">
                              <button
                                onClick={() => void handleApprove(c)}
                                className="p-1.5 rounded bg-emerald-600/20 hover:bg-emerald-600/40 text-emerald-300 cursor-pointer"
                                title="Setujui & Eksekusi"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => void handleReject(c)}
                                className="p-1.5 rounded bg-red-600/20 hover:bg-red-600/40 text-red-300 cursor-pointer"
                                title="Tolak"
                              >
                                <XCircle className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: TWO-KEY APPROVAL QUEUE */}
      {tab === 'pending' && (
        <div className="space-y-3">
          {pendingCases.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 bg-slate-900 border border-slate-800 rounded-xl">
              ✅ Tidak ada antrean Two-Key Approval (Pasal 17) saat ini.
            </div>
          ) : (
            pendingCases.map((c) => (
              <div
                key={c.id}
                className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 flex flex-wrap items-center justify-between gap-4"
              >
                <div className="space-y-1 text-xs">
                  <div className="font-semibold text-amber-200 flex items-center gap-1.5">
                    <ShieldAlert className="w-4 h-4" />
                    Kasus #{c.id} — {c.target_username} ({c.pasal_label})
                  </div>
                  <div className="text-slate-200">
                    +{c.points} Poin → <strong>{ACTION_LABELS[c.action_type]?.label}</strong> (Total:{' '}
                    {Math.min(6, c.total_points_after)}/6) • Diajukan oleh @{c.moderator_username}
                  </div>
                  <div className="text-slate-300">Kronologi: {c.reason}</div>
                  <div className="text-indigo-300">Bukti: {c.evidence}</div>
                </div>
                {isSuperAdmin && (
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => void handleApprove(c)}
                      className="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium cursor-pointer"
                    >
                      ✅ Setujui &amp; Eksekusi
                    </button>
                    <button
                      onClick={() => void handleReject(c)}
                      className="px-3 py-2 rounded-lg bg-red-600/20 hover:bg-red-600/30 text-red-300 text-xs font-medium cursor-pointer"
                    >
                      ❌ Tolak
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 3: BAB V INTERNAL STAFF EVALS */}
      {tab === 'staff' && (
        <div className="space-y-3">
          {staffEvals.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 bg-slate-900 border border-slate-800 rounded-xl">
              Belum ada catatan Evaluasi Internal Staff (Bab V Pasal 14–16).
            </div>
          ) : (
            staffEvals.map((ev) => (
              <div
                key={ev.id}
                className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-1.5 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-purple-300">
                    #{ev.id} • {ev.staff_username} — Divisi {ev.division}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    {new Date(ev.created_at + 'Z').toLocaleString('id-ID')}
                  </span>
                </div>
                <div className="text-white font-medium">{ev.pasal_title}</div>
                <p className="text-slate-300">{ev.description}</p>
                <div className="text-amber-300">Sanksi: {ev.sanction}</div>
                <div className="text-slate-400">
                  Keputusan Sepihak: {ev.unilateral_status} • Disetujui: {ev.approved_by}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* TAB 4: SETTINGS */}
      {tab === 'settings' && settings && (
        <form
          onSubmit={handleSaveSettings}
          className="p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-white">
              Konfigurasi Role &amp; Channel Mod Tools
            </h2>
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-200">
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!isSuperAdmin}
                  checked={settings.enabled}
                  onChange={(e) => setSettings({ ...settings, enabled: e.target.checked })}
                />
                Aktifkan !modpanel
              </label>
              <label className="flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!isSuperAdmin}
                  checked={settings.requireTwoKeyApproval}
                  onChange={(e) =>
                    setSettings({ ...settings, requireTwoKeyApproval: e.target.checked })
                  }
                />
                Two-Key Approval (Pasal 17: Perm Ban / Donatur / Staff)
              </label>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="text-xs text-slate-400 block mb-1">
                Channel Log Internal (#moderator-logs)
              </label>
              <select
                disabled={!isSuperAdmin}
                value={settings.modLogChannelId}
                onChange={(e) => setSettings({ ...settings, modLogChannelId: e.target.value })}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-white"
              >
                <option value="">-- Ikuti setting Staff Tracker / Belum diset --</option>
                {guildChannels.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    #{ch.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-xs text-slate-400 block mb-1">
                Channel Two-Key Approval (Opsional — default ke #moderator-logs)
              </label>
              <select
                disabled={!isSuperAdmin}
                value={settings.approvalChannelId}
                onChange={(e) => setSettings({ ...settings, approvalChannelId: e.target.value })}
                className="w-full px-3 py-2 bg-slate-950 border border-slate-800 rounded-lg text-xs text-white"
              >
                <option value="">-- Sama dengan #moderator-logs --</option>
                {guildChannels.map((ch) => (
                  <option key={ch.id} value={ch.id}>
                    #{ch.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Role Pickers */}
          {(
            [
              {
                key: 'modRoleIds',
                label: 'Role Moderator (Boleh pakai !modpanel & semua aksi sesuai pasal)',
                activeCls: 'bg-indigo-500/25 border-indigo-500/50 text-indigo-200',
              },
              {
                key: 'approverRoleIds',
                label: 'Role Koordinator / Approver (Two-Key Approval, Banding & Evaluasi Staff Bab V)',
                activeCls: 'bg-amber-500/25 border-amber-500/50 text-amber-200',
              },
              {
                key: 'protectedRoleIds',
                label: 'Role Terlindungi Tambahan (Pemicu Two-Key selain Donatur & Staff otomatis)',
                activeCls: 'bg-purple-500/25 border-purple-500/50 text-purple-200',
              },
            ] as const
          ).map((sec) => (
            <div key={sec.key} className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300 font-medium">{sec.label}</span>
                <span className="text-slate-500">{settings[sec.key].length} dipilih</span>
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-2 rounded-lg bg-slate-950 border border-slate-800">
                {guildRoles.map((gr) => {
                  const active = settings[sec.key].includes(gr.id);
                  return (
                    <button
                      key={gr.id}
                      type="button"
                      disabled={!isSuperAdmin}
                      onClick={() => toggleRole(sec.key, gr.id)}
                      className={`px-2 py-1 rounded-md text-[11px] border cursor-pointer disabled:cursor-default ${
                        active
                          ? sec.activeCls
                          : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {active ? '✓ ' : ''}@{gr.name}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}

          {isSuperAdmin && (
            <div className="flex justify-end">
              <button
                type="submit"
                className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                Simpan Pengaturan Mod Tools
              </button>
            </div>
          )}
        </form>
      )}
    </div>
  );
}
