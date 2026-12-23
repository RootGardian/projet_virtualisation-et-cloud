import React, { useState, useEffect, useMemo } from 'react';

const EMPTY_ASSET = {
  name: '',
  ip_address: '',
  os: '',
  environment: 'Production',
  status: 'Actif',
  description: '',
};

const EMPTY_USER = {
  username: '',
  password: '',
  role: 'user',
};

const ENVIRONMENTS = ['Lab', 'Staging', 'Production'];
const STATUSES = ['Actif', 'Maintenance', 'Hors-ligne'];

function formatDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function App() {
  const [token, setToken] = useState(() => localStorage.getItem('scam_token') || '');
  const [user, setUser] = useState(() => {
    const raw = localStorage.getItem('scam_user');
    return raw ? JSON.parse(raw) : null;
  });

  // Login state
  const [loginForm, setLoginForm] = useState({ username: '', password: '' });
  const [loginError, setLoginError] = useState('');
  const [loading, setLoading] = useState(false);

  // Navigation & feedback
  const [activeTab, setActiveTab] = useState('assets');
  const [feedback, setFeedback] = useState({ type: '', message: '' });

  // Assets state
  const [assets, setAssets] = useState([]);
  const [assetForm, setAssetForm] = useState(EMPTY_ASSET);
  const [editingId, setEditingId] = useState(null);
  const [isAssetModalOpen, setIsAssetModalOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterEnv, setFilterEnv] = useState('ALL');
  const [filterStatus, setFilterStatus] = useState('ALL');

  // Users state (admin only)
  const [users, setUsers] = useState([]);
  const [userForm, setUserForm] = useState(EMPTY_USER);
  const [isUserModalOpen, setIsUserModalOpen] = useState(false);
  const [userSearch, setUserSearch] = useState('');
  const [filterRole, setFilterRole] = useState('ALL');

  const isAdmin = user?.role === 'admin';

  function notify(type, message) {
    setFeedback({ type, message });
    setTimeout(() => {
      setFeedback((prev) => (prev.message === message ? { type: '', message: '' } : prev));
    }, 4000);
  }

  function handleLogout() {
    localStorage.removeItem('scam_token');
    localStorage.removeItem('scam_user');
    setToken('');
    setUser(null);
    setAssets([]);
    setUsers([]);
    setActiveTab('assets');
    setEditingId(null);
    setIsAssetModalOpen(false);
    setIsUserModalOpen(false);
    setAssetForm(EMPTY_ASSET);
    setUserForm(EMPTY_USER);
  }

  async function apiFetch(url, options = {}) {
    const res = await fetch(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...(options.headers || {}),
      },
    });

    if (res.status === 401 && token) {
      handleLogout();
      throw new Error('Session expirée, veuillez vous reconnecter.');
    }

    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Une erreur est survenue');
    }
    return data;
  }

  async function loadAssets() {
    try {
      const data = await apiFetch('/api/assets');
      setAssets(data);
    } catch (err) {
      notify('error', err.message);
    }
  }

  async function loadUsers() {
    if (!isAdmin) return;
    try {
      const data = await apiFetch('/api/users');
      setUsers(data);
    } catch (err) {
      notify('error', err.message);
    }
  }

  useEffect(() => {
    if (token && user) {
      loadAssets();
      if (user.role === 'admin') {
        loadUsers();
      }
    }
  }, [token]);

  useEffect(() => {
    if (!isAssetModalOpen && !isUserModalOpen) return;
    function onKeyDown(e) {
      if (e.key === 'Escape') {
        if (isAssetModalOpen) closeAssetModal();
        if (isUserModalOpen) closeUserModal();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isAssetModalOpen, isUserModalOpen]);

  async function handleLogin(e) {
    e.preventDefault();
    setLoginError('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(loginForm),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || 'Identifiants invalides');
      }
      localStorage.setItem('scam_token', data.token);
      localStorage.setItem('scam_user', JSON.stringify(data.user));
      setToken(data.token);
      setUser(data.user);
      setLoginForm({ username: '', password: '' });
    } catch (err) {
      setLoginError(err.message);
    } finally {
      setLoading(false);
    }
  }

  function openCreateModal() {
    setEditingId(null);
    setAssetForm(EMPTY_ASSET);
    setIsAssetModalOpen(true);
  }

  function startEdit(asset) {
    setEditingId(asset.id);
    setAssetForm({
      name: asset.name,
      ip_address: asset.ip_address,
      os: asset.os,
      environment: asset.environment,
      status: asset.status,
      description: asset.description || '',
    });
    setIsAssetModalOpen(true);
  }

  function closeAssetModal() {
    setIsAssetModalOpen(false);
    setEditingId(null);
    setAssetForm(EMPTY_ASSET);
  }

  function openUserModal() {
    setUserForm(EMPTY_USER);
    setIsUserModalOpen(true);
  }

  function closeUserModal() {
    setIsUserModalOpen(false);
    setUserForm(EMPTY_USER);
  }

  async function handleAssetSubmit(e) {
    e.preventDefault();
    try {
      if (editingId) {
        const updated = await apiFetch(`/api/assets/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify(assetForm),
        });
        setAssets((prev) => prev.map((a) => (a.id === editingId ? updated : a)));
        notify('success', `Actif « ${updated.name} » mis à jour.`);
      } else {
        const created = await apiFetch('/api/assets', {
          method: 'POST',
          body: JSON.stringify(assetForm),
        });
        setAssets((prev) => [created, ...prev]);
        notify('success', `Actif « ${created.name} » ajouté.`);
      }
      closeAssetModal();
    } catch (err) {
      notify('error', err.message);
    }
  }

  async function handleDeleteAsset(asset) {
    if (!isAdmin) return;
    try {
      await apiFetch(`/api/assets/${asset.id}`, { method: 'DELETE' });
      setAssets((prev) => prev.filter((a) => a.id !== asset.id));
      if (editingId === asset.id) {
        closeAssetModal();
      }
      notify('success', `Actif « ${asset.name} » supprimé.`);
    } catch (err) {
      notify('error', err.message);
    }
  }

  async function handleCreateUser(e) {
    e.preventDefault();
    try {
      const created = await apiFetch('/api/users', {
        method: 'POST',
        body: JSON.stringify(userForm),
      });
      setUsers((prev) => [...prev, created]);
      closeUserModal();
      notify('success', `Utilisateur « ${created.username} » créé.`);
    } catch (err) {
      notify('error', err.message);
    }
  }

  const stats = useMemo(() => {
    const total = assets.length;
    const prod = assets.filter((a) => a.environment === 'Production').length;
    const issues = assets.filter(
      (a) => a.status === 'Maintenance' || a.status === 'Hors-ligne'
    ).length;
    return { total, prod, issues };
  }, [assets]);

  const userStats = useMemo(() => {
    const total = users.length;
    const admins = users.filter((u) => u.role === 'admin').length;
    const standard = users.filter((u) => u.role === 'user').length;
    return { total, admins, standard };
  }, [users]);

  const filteredAssets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return assets.filter((asset) => {
      const matchesQuery =
        !q ||
        asset.name.toLowerCase().includes(q) ||
        asset.ip_address.toLowerCase().includes(q) ||
        asset.os.toLowerCase().includes(q) ||
        (asset.description || '').toLowerCase().includes(q);
      const matchesEnv = filterEnv === 'ALL' || asset.environment === filterEnv;
      const matchesStatus = filterStatus === 'ALL' || asset.status === filterStatus;
      return matchesQuery && matchesEnv && matchesStatus;
    });
  }, [assets, searchQuery, filterEnv, filterStatus]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return users.filter((u) => {
      const matchesQuery = !q || u.username.toLowerCase().includes(q);
      const matchesRole = filterRole === 'ALL' || u.role === filterRole;
      return matchesQuery && matchesRole;
    });
  }, [users, userSearch, filterRole]);

  if (!token || !user) {
    return (
      <div className="login-split">
        <aside className="login-brand-panel">
          <div className="login-brand-top">
            <div className="brand-mark">
              <span className="brand-shield">SCAM</span>
              <span className="brand-tag">CLOUD CONSOLE</span>
            </div>
            <h1>Secure Cloud Asset Manager</h1>
            <p className="login-lead">
              Console centralisée d’inventaire, de gouvernance et de supervision des actifs
              d’infrastructure multi-environnements.
            </p>
            <ul className="login-specs">
              <li>Inventaire temps réel des nœuds Lab, Staging et Production</li>
              <li>Contrôle d’accès basé sur les rôles (RBAC)</li>
              <li>Suivi de disponibilité et traçabilité des environnements</li>
            </ul>
          </div>


        </aside>

        <main className="login-form-panel">
          <div className="login-form-container">
            <div className="login-form-header">
              <h2>Connexion à la console</h2>
              <p>Saisissez vos identifiants pour accéder à l’espace d’administration.</p>
            </div>

            {loginError && <div className="alert alert-error">{loginError}</div>}

            <form onSubmit={handleLogin} className="form-stack">
              <label>
                Nom d’utilisateur
                <input
                  type="text"
                  value={loginForm.username}
                  onChange={(e) =>
                    setLoginForm({ ...loginForm, username: e.target.value })
                  }
                  placeholder="ex: admin"
                  autoComplete="username"
                  required
                />
              </label>

              <label>
                Mot de passe
                <input
                  type="password"
                  value={loginForm.password}
                  onChange={(e) =>
                    setLoginForm({ ...loginForm, password: e.target.value })
                  }
                  placeholder="••••••••"
                  autoComplete="current-password"
                  required
                />
              </label>

              <button
                type="submit"
                className="btn btn-primary btn-block"
                disabled={loading}
              >
                {loading ? 'Authentification...' : 'Se connecter'}
              </button>
            </form>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="console-layout">
      <aside className="sidebar">
        <div className="sidebar-top">
          <div className="sidebar-brand">
            <span className="brand-shield">SCAM</span>
            <div className="sidebar-brand-text">
              <strong>Asset Manager</strong>
              <span className="env-pill">CLOUD / LOCAL</span>
            </div>
          </div>

          <nav className="sidebar-nav" aria-label="Navigation principale">
            <span className="nav-section-label">Infrastructure</span>
            <button
              type="button"
              className={`sidebar-link ${activeTab === 'assets' ? 'active' : ''}`}
              onClick={() => setActiveTab('assets')}
            >
              <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <rect x="3" y="4" width="18" height="6" rx="1.5" />
                <rect x="3" y="14" width="18" height="6" rx="1.5" />
                <circle cx="7" cy="7" r="1" fill="currentColor" stroke="none" />
                <circle cx="7" cy="17" r="1" fill="currentColor" stroke="none" />
              </svg>
              Inventaire des actifs
            </button>
            {isAdmin && (
              <button
                type="button"
                className={`sidebar-link ${activeTab === 'users' ? 'active' : ''}`}
                onClick={() => {
                  setActiveTab('users');
                  loadUsers();
                }}
              >
                <svg className="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                  <circle cx="9" cy="7" r="4" />
                  <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                  <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                </svg>
                Gestion des utilisateurs
              </button>
            )}
          </nav>
        </div>

        <div className="sidebar-footer">
          <div className="sidebar-profile">
            <div className="profile-identity">
              <span className="profile-avatar">
                {user.username.charAt(0).toUpperCase()}
              </span>
              <span className="profile-name">{user.username}</span>
            </div>
            <span className={`role-tag role-${user.role}`}>
              {user.role.toUpperCase()}
            </span>
          </div>
          <button
            type="button"
            className="btn-logout"
            onClick={handleLogout}
          >
            Déconnexion
          </button>
        </div>
      </aside>

      <div className="workspace">
        <header className="page-header">
          <div>
            <h1>
              {activeTab === 'assets'
                ? 'Inventaire des actifs'
                : 'Gestion des utilisateurs'}
            </h1>
            <p className="page-subtitle">
              {activeTab === 'assets'
                ? 'Supervision et administration des ressources cloud enregistrées'
                : 'Administration des comptes et des permissions d’accès'}
            </p>
          </div>

          {activeTab === 'assets' && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={openCreateModal}
            >
              + Nouvel actif
            </button>
          )}

          {activeTab === 'users' && isAdmin && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={openUserModal}
            >
              + Nouvel utilisateur
            </button>
          )}
        </header>

        <main className="main-content">
          {feedback.message && (
            <div className={`alert alert-${feedback.type}`}>{feedback.message}</div>
          )}

          {activeTab === 'assets' && (
            <>
              <section className="kpi-grid">
                <div className="kpi-card">
                  <span className="kpi-label">Total actifs</span>
                  <strong className="kpi-value">{stats.total}</strong>
                </div>
                <div className="kpi-card">
                  <span className="kpi-label">Production</span>
                  <strong className="kpi-value">{stats.prod}</strong>
                </div>
                <div className="kpi-card">
                  <span className="kpi-label">Maintenance / Hors-ligne</span>
                  <strong className={`kpi-value ${stats.issues > 0 ? 'text-danger' : ''}`}>
                    {stats.issues}
                  </strong>
                </div>
              </section>

              <section className="panel table-panel">
                <div className="table-toolbar">
                  <div className="toolbar-title">
                    <h2>Ressources ({filteredAssets.length})</h2>
                  </div>
                  <div className="filters-bar">
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Rechercher hôte, IP, OS..."
                      className="filter-input"
                    />
                    <select
                      value={filterEnv}
                      onChange={(e) => setFilterEnv(e.target.value)}
                    >
                      <option value="ALL">Environnement : Tous</option>
                      {ENVIRONMENTS.map((env) => (
                        <option key={env} value={env}>
                          {env}
                        </option>
                      ))}
                    </select>
                    <select
                      value={filterStatus}
                      onChange={(e) => setFilterStatus(e.target.value)}
                    >
                      <option value="ALL">Statut : Tous</option>
                      {STATUSES.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Nom d’hôte</th>
                        <th>Adresse IP</th>
                        <th>Système (OS)</th>
                        <th>Environnement</th>
                        <th>Statut</th>
                        <th>Description</th>
                        <th className="th-actions">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredAssets.length === 0 ? (
                        <tr>
                          <td colSpan="7" className="empty-state">
                            Aucun actif ne correspond aux critères actuels.
                          </td>
                        </tr>
                      ) : (
                        filteredAssets.map((asset) => (
                          <tr key={asset.id}>
                            <td>
                              <span className="mono fw-bold">{asset.name}</span>
                            </td>
                            <td>
                              <code className="mono ip-code">{asset.ip_address}</code>
                            </td>
                            <td>
                              <span className="mono os-text">{asset.os}</span>
                            </td>
                            <td>
                              <span
                                className={`badge env-${asset.environment.toLowerCase()}`}
                              >
                                {asset.environment}
                              </span>
                            </td>
                            <td>
                              <span
                                className={`badge status-badge status-${asset.status
                                  .toLowerCase()
                                  .replace(/[^a-z]/g, '')}`}
                              >
                                <span className="status-dot" />
                                {asset.status}
                              </span>
                            </td>
                            <td className="desc-cell">
                              {asset.description || '—'}
                            </td>
                            <td className="actions-cell">
                              <button
                                type="button"
                                className="btn-link btn-link-primary"
                                onClick={() => startEdit(asset)}
                              >
                                Éditer
                              </button>
                              {isAdmin && (
                                <button
                                  type="button"
                                  className="btn-link btn-link-danger"
                                  onClick={() => handleDeleteAsset(asset)}
                                >
                                  Supprimer
                                </button>
                              )}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}

          {activeTab === 'users' && isAdmin && (
            <>
              <section className="kpi-grid">
                <div className="kpi-card">
                  <span className="kpi-label">Total comptes</span>
                  <strong className="kpi-value">{userStats.total}</strong>
                </div>
                <div className="kpi-card">
                  <span className="kpi-label">Administrateurs</span>
                  <strong className="kpi-value">{userStats.admins}</strong>
                </div>
                <div className="kpi-card">
                  <span className="kpi-label">Utilisateurs standard</span>
                  <strong className="kpi-value">{userStats.standard}</strong>
                </div>
              </section>

              <section className="panel table-panel">
                <div className="table-toolbar">
                  <div className="toolbar-title">
                    <h2>Utilisateurs enregistrés ({filteredUsers.length})</h2>
                  </div>
                  <div className="filters-bar">
                    <input
                      type="search"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Rechercher un identifiant..."
                      className="filter-input"
                    />
                    <select
                      value={filterRole}
                      onChange={(e) => setFilterRole(e.target.value)}
                    >
                      <option value="ALL">Rôle : Tous</option>
                      <option value="admin">admin</option>
                      <option value="user">user</option>
                    </select>
                  </div>
                </div>

                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>ID</th>
                        <th>Nom d’utilisateur</th>
                        <th>Rôle</th>
                        <th>Permissions</th>
                        <th>Date de création</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredUsers.length === 0 ? (
                        <tr>
                          <td colSpan="5" className="empty-state">
                            Aucun utilisateur trouvé.
                          </td>
                        </tr>
                      ) : (
                        filteredUsers.map((u) => (
                          <tr key={u.id}>
                            <td>
                              <span className="mono text-muted">#{u.id}</span>
                            </td>
                            <td className="fw-bold">{u.username}</td>
                            <td>
                              <span className={`role-tag role-${u.role}`}>
                                {u.role.toUpperCase()}
                              </span>
                            </td>
                            <td className="desc-cell">
                              {u.role === 'admin'
                                ? 'Accès complet (actifs, suppression, comptes)'
                                : 'Lecture, création et édition des actifs'}
                            </td>
                            <td>
                              <span className="mono os-text">
                                {formatDate(u.created_at)}
                              </span>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}
        </main>
      </div>

      {isAssetModalOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="asset-modal-title"
          onClick={closeAssetModal}
        >
          <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h2 id="asset-modal-title">
                  {editingId
                    ? `Modifier l’actif #${editingId}`
                    : 'Ajouter un nouvel actif'}
                </h2>
                <p className="modal-subtitle">
                  Renseignez les caractéristiques techniques de la ressource.
                </p>
              </div>
              <button
                type="button"
                className="modal-close"
                aria-label="Fermer"
                onClick={closeAssetModal}
              >
                ×
              </button>
            </div>

            <form onSubmit={handleAssetSubmit} className="modal-form">
              <div className="asset-form-grid">
                <label>
                  Nom d’hôte *
                  <input
                    type="text"
                    className="mono"
                    value={assetForm.name}
                    onChange={(e) =>
                      setAssetForm({ ...assetForm, name: e.target.value })
                    }
                    placeholder="ex: prod-api-01"
                    required
                  />
                </label>

                <label>
                  Adresse IP *
                  <input
                    type="text"
                    className="mono"
                    value={assetForm.ip_address}
                    onChange={(e) =>
                      setAssetForm({ ...assetForm, ip_address: e.target.value })
                    }
                    placeholder="ex: 10.0.1.25"
                    required
                  />
                </label>

                <label className="full-width">
                  Système d’exploitation *
                  <input
                    type="text"
                    className="mono"
                    value={assetForm.os}
                    onChange={(e) =>
                      setAssetForm({ ...assetForm, os: e.target.value })
                    }
                    placeholder="ex: Ubuntu 24.04 LTS"
                    required
                  />
                </label>

                <label>
                  Environnement *
                  <select
                    value={assetForm.environment}
                    onChange={(e) =>
                      setAssetForm({ ...assetForm, environment: e.target.value })
                    }
                  >
                    {ENVIRONMENTS.map((env) => (
                      <option key={env} value={env}>
                        {env}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  Statut *
                  <select
                    value={assetForm.status}
                    onChange={(e) =>
                      setAssetForm({ ...assetForm, status: e.target.value })
                    }
                  >
                    {STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="full-width">
                  Description
                  <input
                    type="text"
                    value={assetForm.description}
                    onChange={(e) =>
                      setAssetForm({ ...assetForm, description: e.target.value })
                    }
                    placeholder="Rôle du serveur, cluster, notes de sécurité..."
                  />
                </label>
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={closeAssetModal}
                >
                  Annuler
                </button>
                <button type="submit" className="btn btn-primary">
                  {editingId ? 'Enregistrer les modifications' : 'Créer l’actif'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {isUserModalOpen && isAdmin && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="user-modal-title"
          onClick={closeUserModal}
        >
          <div className="modal-dialog modal-dialog-sm" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h2 id="user-modal-title">Créer un utilisateur</h2>
                <p className="modal-subtitle">
                  Attribuez un identifiant et un rôle d’accès à la console.
                </p>
              </div>
              <button
                type="button"
                className="modal-close"
                aria-label="Fermer"
                onClick={closeUserModal}
              >
                ×
              </button>
            </div>

            <form onSubmit={handleCreateUser} className="modal-form">
              <div className="form-stack">
                <label>
                  Nom d’utilisateur *
                  <input
                    type="text"
                    value={userForm.username}
                    onChange={(e) =>
                      setUserForm({ ...userForm, username: e.target.value })
                    }
                    placeholder="ex: devops-alice"
                    required
                  />
                </label>

                <label>
                  Mot de passe *
                  <input
                    type="password"
                    value={userForm.password}
                    onChange={(e) =>
                      setUserForm({ ...userForm, password: e.target.value })
                    }
                    placeholder="Mot de passe sécurisé"
                    required
                  />
                </label>

                <label>
                  Rôle *
                  <select
                    value={userForm.role}
                    onChange={(e) =>
                      setUserForm({ ...userForm, role: e.target.value })
                    }
                  >
                    <option value="user">user — Lecture et gestion des actifs</option>
                    <option value="admin">admin — Administration complète</option>
                  </select>
                </label>
              </div>

              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={closeUserModal}
                >
                  Annuler
                </button>
                <button type="submit" className="btn btn-primary">
                  Créer le compte
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
