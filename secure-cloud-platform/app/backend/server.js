const express = require('express');
const cors = require('cors');
const net = require('node:net');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

const PORT = Number(process.env.PORT) || 3000;
const APP_VERSION = process.env.APP_VERSION || '1.0.0';

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret) {
    throw new Error('JWT_SECRET environment variable is required');
  }
  return secret;
}

const ALLOWED_ENVIRONMENTS = ['Lab', 'Staging', 'Production'];
const ALLOWED_STATUSES = ['Actif', 'Maintenance', 'Hors-ligne'];
const ALLOWED_ROLES = ['admin', 'user'];
const USERNAME_REGEX = /^[a-zA-Z0-9._-]{3,50}$/;
const STRONG_PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*[\d\W]).{8,128}$/;

function createPool() {
  return new Pool({
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT) || 5432,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
  });
}

async function initDatabase(pool, maxRetries = 10, delayMs = 3000) {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      await pool.query('SELECT 1');

      await pool.query(`
        CREATE TABLE IF NOT EXISTS users (
          id SERIAL PRIMARY KEY,
          username VARCHAR(100) UNIQUE NOT NULL,
          password VARCHAR(255) NOT NULL,
          role VARCHAR(20) NOT NULL CHECK (role IN ('admin', 'user')),
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
      `);

      await pool.query(`
        CREATE TABLE IF NOT EXISTS assets (
          id SERIAL PRIMARY KEY,
          name VARCHAR(150) NOT NULL,
          ip_address VARCHAR(45) NOT NULL,
          os VARCHAR(100) NOT NULL,
          environment VARCHAR(50) NOT NULL,
          status VARCHAR(50) NOT NULL,
          description TEXT DEFAULT '',
          created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
          updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
      `);

      if (process.env.SEED_ADMIN_PASSWORD) {
        await seedDefaultUser(pool, 'admin', process.env.SEED_ADMIN_PASSWORD, 'admin');
      }
      if (process.env.SEED_USER_PASSWORD) {
        await seedDefaultUser(pool, 'user', process.env.SEED_USER_PASSWORD, 'user');
      }

      console.log('Database initialized successfully');
      return;
    } catch (err) {
      console.error(
        `Database connection attempt ${attempt}/${maxRetries} failed: ${err.message}`
      );
      if (attempt === maxRetries) {
        throw err;
      }
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}

async function seedDefaultUser(pool, username, plainPassword, role) {
  const existing = await pool.query(
    'SELECT id FROM users WHERE username = $1',
    [username]
  );
  if (existing.rows.length === 0) {
    const hashed = await bcrypt.hash(plainPassword, 10);
    await pool.query(
      'INSERT INTO users (username, password, role) VALUES ($1, $2, $3)',
      [username, hashed, role]
    );
  }
}

function authenticateToken(req, res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Token manquant ou invalide' });
  }

  const token = authHeader.slice(7);
  try {
    const decoded = jwt.verify(token, getJwtSecret(), { algorithms: ['HS256'] });
    req.user = {
      id: decoded.id,
      username: decoded.username,
      role: decoded.role,
    };
    return next();
  } catch (err) {
    return res.status(401).json({ error: 'Token expiré ou invalide' });
  }
}

function requireAdmin(req, res, next) {
  if (!req.user || req.user.role !== 'admin') {
    return res
      .status(403)
      .json({ error: 'Accès réservé aux administrateurs' });
  }
  return next();
}

function createRateLimiter({ windowMs, max, message }) {
  const hits = new Map();

  return (req, res, next) => {
    const now = Date.now();
    const key = req.ip || req.socket?.remoteAddress || 'unknown';
    const entry = hits.get(key);

    if (!entry || now - entry.windowStart >= windowMs) {
      hits.set(key, { count: 1, windowStart: now });
      return next();
    }

    if (entry.count >= max) {
      const retryAfterSec = Math.ceil((windowMs - (now - entry.windowStart)) / 1000);
      res.setHeader('Retry-After', String(Math.max(1, retryAfterSec)));
      return res.status(429).json({ error: message });
    }

    entry.count += 1;
    return next();
  };
}

function validateAssetInput(body) {
  const { name, ip_address, os, environment, status, description } = body || {};

  if (!name || !ip_address || !os || !environment || !status) {
    return {
      error: 'Les champs name, ip_address, os, environment et status sont requis',
    };
  }

  const cleanName = String(name).trim();
  const cleanIp = String(ip_address).trim();
  const cleanOs = String(os).trim();
  const cleanDesc = description ? String(description).trim() : '';

  if (!cleanName || cleanName.length > 150) {
    return { error: 'Le nom doit contenir entre 1 et 150 caractères' };
  }
  if (net.isIP(cleanIp) === 0) {
    return { error: 'Adresse IP invalide (IPv4 ou IPv6 attendue)' };
  }
  if (!cleanOs || cleanOs.length > 100) {
    return { error: 'Le système d’exploitation doit contenir entre 1 et 100 caractères' };
  }
  if (cleanDesc.length > 1000) {
    return { error: 'La description ne peut pas dépasser 1000 caractères' };
  }
  if (!ALLOWED_ENVIRONMENTS.includes(environment)) {
    return { error: 'Environnement invalide' };
  }
  if (!ALLOWED_STATUSES.includes(status)) {
    return { error: 'Statut invalide' };
  }

  return {
    data: {
      name: cleanName,
      ip_address: cleanIp,
      os: cleanOs,
      environment,
      status,
      description: cleanDesc,
    },
  };
}

function createApp(pool) {
  const app = express();
  app.disable('x-powered-by');

  // Security headers on all API responses
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
    res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  const allowedOrigins = (
    process.env.CORS_ORIGIN || 'http://localhost:5173,http://localhost:8080'
  )
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
          return callback(null, true);
        }
        return callback(new Error('Origine CORS non autorisée'));
      },
      methods: ['GET', 'POST', 'PUT', 'DELETE'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    })
  );

  app.use(express.json({ limit: '16kb' }));

  const apiLimiter = createRateLimiter({
    windowMs: 60 * 1000,
    max: 120,
    message: 'Trop de requêtes, veuillez réessayer dans un instant.',
  });
  const loginLimiter = createRateLimiter({
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: 'Trop de tentatives de connexion. Réessayez plus tard.',
  });

  app.use('/api', apiLimiter);

  // Healthcheck
  app.get('/api/health', async (req, res) => {
    try {
      await pool.query('SELECT 1');
      return res.status(200).json({
        status: 'UP',
        db: 'CONNECTED',
        version: APP_VERSION,
      });
    } catch (err) {
      return res.status(503).json({
        status: 'DOWN',
        db: 'DISCONNECTED',
        version: APP_VERSION,
      });
    }
  });

  // Auth login
  app.post('/api/auth/login', loginLimiter, async (req, res) => {
    const { username, password } = req.body || {};
    if (!username || !password) {
      return res
        .status(400)
        .json({ error: 'Identifiant et mot de passe requis' });
    }

    try {
      const result = await pool.query(
        'SELECT id, username, password, role FROM users WHERE username = $1',
        [String(username).trim()]
      );
      if (result.rows.length === 0) {
        return res.status(401).json({ error: 'Identifiants invalides' });
      }

      const user = result.rows[0];
      const valid = await bcrypt.compare(String(password), user.password);
      if (!valid) {
        return res.status(401).json({ error: 'Identifiants invalides' });
      }

      const payload = {
        id: user.id,
        username: user.username,
        role: user.role,
      };
      const token = jwt.sign(payload, getJwtSecret(), {
        expiresIn: '2h',
        algorithm: 'HS256',
      });

      return res.status(200).json({
        token,
        user: payload,
      });
    } catch (err) {
      console.error('Login error:', err);
      return res.status(500).json({ error: 'Erreur interne du serveur' });
    }
  });

  // Users management (admin only)
  app.get('/api/users', authenticateToken, requireAdmin, async (req, res) => {
    try {
      const result = await pool.query(
        'SELECT id, username, role, created_at FROM users ORDER BY id ASC'
      );
      return res.status(200).json(result.rows);
    } catch (err) {
      console.error('List users error:', err);
      return res.status(500).json({ error: 'Erreur interne du serveur' });
    }
  });

  app.post('/api/users', authenticateToken, requireAdmin, async (req, res) => {
    const { username, password, role } = req.body || {};
    if (!username || !password) {
      return res
        .status(400)
        .json({ error: 'Nom d’utilisateur et mot de passe requis' });
    }

    const cleanUsername = String(username).trim();
    if (!USERNAME_REGEX.test(cleanUsername)) {
      return res.status(400).json({
        error: 'Nom d’utilisateur invalide (3-50 caractères alphanumériques, . _ -)',
      });
    }
    if (!STRONG_PASSWORD_REGEX.test(String(password))) {
      return res.status(400).json({
        error: 'Mot de passe trop faible (min 8 caractères, 1 majuscule, 1 minuscule, 1 chiffre ou symbole)',
      });
    }

    const userRole = role || 'user';
    if (!ALLOWED_ROLES.includes(userRole)) {
      return res.status(400).json({ error: 'Rôle invalide (admin ou user)' });
    }

    try {
      const hashed = await bcrypt.hash(String(password), 10);
      const result = await pool.query(
        'INSERT INTO users (username, password, role) VALUES ($1, $2, $3) RETURNING id, username, role, created_at',
        [cleanUsername, hashed, userRole]
      );
      return res.status(201).json(result.rows[0]);
    } catch (err) {
      if (err.code === '23505') {
        return res
          .status(409)
          .json({ error: 'Ce nom d’utilisateur existe déjà' });
      }
      console.error('Create user error:', err);
      return res.status(500).json({ error: 'Erreur interne du serveur' });
    }
  });

  // Assets CRUD
  app.get('/api/assets', authenticateToken, async (req, res) => {
    try {
      const result = await pool.query(
        'SELECT id, name, ip_address, os, environment, status, description, created_at, updated_at FROM assets ORDER BY id DESC'
      );
      return res.status(200).json(result.rows);
    } catch (err) {
      console.error('List assets error:', err);
      return res.status(500).json({ error: 'Erreur interne du serveur' });
    }
  });

  app.post('/api/assets', authenticateToken, async (req, res) => {
    const validated = validateAssetInput(req.body);
    if (validated.error) {
      return res.status(400).json({ error: validated.error });
    }
    const { name, ip_address, os, environment, status, description } = validated.data;

    try {
      const result = await pool.query(
        `INSERT INTO assets (name, ip_address, os, environment, status, description)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, name, ip_address, os, environment, status, description, created_at, updated_at`,
        [name, ip_address, os, environment, status, description]
      );
      return res.status(201).json(result.rows[0]);
    } catch (err) {
      console.error('Create asset error:', err);
      return res.status(500).json({ error: 'Erreur interne du serveur' });
    }
  });

  app.put('/api/assets/:id', authenticateToken, async (req, res) => {
    const assetId = Number(req.params.id);
    if (!Number.isInteger(assetId) || assetId <= 0) {
      return res.status(400).json({ error: 'Identifiant d’actif invalide' });
    }

    const validated = validateAssetInput(req.body);
    if (validated.error) {
      return res.status(400).json({ error: validated.error });
    }
    const { name, ip_address, os, environment, status, description } = validated.data;

    try {
      const result = await pool.query(
        `UPDATE assets
         SET name = $1, ip_address = $2, os = $3, environment = $4, status = $5, description = $6, updated_at = CURRENT_TIMESTAMP
         WHERE id = $7
         RETURNING id, name, ip_address, os, environment, status, description, created_at, updated_at`,
        [name, ip_address, os, environment, status, description, assetId]
      );

      if (result.rows.length === 0) {
        return res.status(404).json({ error: 'Actif introuvable' });
      }

      return res.status(200).json(result.rows[0]);
    } catch (err) {
      console.error('Update asset error:', err);
      return res.status(500).json({ error: 'Erreur interne du serveur' });
    }
  });

  app.delete(
    '/api/assets/:id',
    authenticateToken,
    requireAdmin,
    async (req, res) => {
      const assetId = Number(req.params.id);
      if (!Number.isInteger(assetId) || assetId <= 0) {
        return res.status(400).json({ error: 'Identifiant d’actif invalide' });
      }

      try {
        const result = await pool.query(
          'DELETE FROM assets WHERE id = $1 RETURNING id',
          [assetId]
        );
        if (result.rows.length === 0) {
          return res.status(404).json({ error: 'Actif introuvable' });
        }
        return res.status(200).json({ message: 'Actif supprimé', id: assetId });
      } catch (err) {
        console.error('Delete asset error:', err);
        return res.status(500).json({ error: 'Erreur interne du serveur' });
      }
    }
  );

  return app;
}

if (require.main === module) {
  const requiredEnv = ['JWT_SECRET', 'DB_USER', 'DB_PASSWORD', 'DB_NAME'];
  const missing = requiredEnv.filter((key) => !process.env[key]);
  if (missing.length > 0) {
    console.error(`Missing required environment variables: ${missing.join(', ')}`);
    process.exit(1);
  }

  const pool = createPool();
  const app = createApp(pool);

  initDatabase(pool)
    .then(() => {
      app.listen(PORT, () => {
        console.log(`SCAM backend listening on port ${PORT} (v${APP_VERSION})`);
      });
    })
    .catch((err) => {
      console.error('Fatal database initialization error:', err);
      process.exit(1);
    });
}

module.exports = {
  createApp,
  createPool,
  initDatabase,
  authenticateToken,
  requireAdmin,
};

