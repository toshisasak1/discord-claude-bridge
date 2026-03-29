#!/usr/bin/env node

// Discord → Claude Code Bridge
// Routes Discord messages to Claude Code CLI (claude -p)
// https://github.com/toshikurauchi/discord-claude-bridge

require('dotenv').config({ path: __dirname + '/.env' });
const { Client, GatewayIntentBits, Partials } = require('discord.js');
const { spawn } = require('child_process');
const path = require('path');

// --- Configuration ---
const CONFIG = {
  token: process.env.DISCORD_TOKEN,
  channelIds: (process.env.CHANNEL_IDS || '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean),
  claudePath: process.env.CLAUDE_PATH || 'claude',
  workDir: process.env.WORK_DIR || process.cwd(),
  maxResponseLength: parseInt(process.env.MAX_RESPONSE_LENGTH, 10) || 1900,
  timeoutMs: parseInt(process.env.TIMEOUT_MS, 10) || 300000,
  allowedRoleIds: (process.env.ALLOWED_ROLE_IDS || '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean),
  sessionMode: process.env.SESSION_MODE || 'thread', // 'thread' | 'channel' | 'user'
};

// --- Validation ---
function validateConfig() {
  const errors = [];
  if (!CONFIG.token) errors.push('DISCORD_TOKEN is required');
  if (CONFIG.channelIds.length === 0) errors.push('CHANNEL_IDS is required (comma-separated Discord channel IDs)');
  if (errors.length > 0) {
    console.error('Configuration errors:');
    errors.forEach((e) => console.error(`  - ${e}`));
    console.error('\nCopy .env.example to .env and fill in the values.');
    process.exit(1);
  }
}

// --- Session Management ---
// key → { active: boolean, lastUsed: Date }
const sessions = new Map();

function getSessionKey(message) {
  switch (CONFIG.sessionMode) {
    case 'user':
      return `user-${message.author.id}`;
    case 'channel':
      return `channel-${message.channel.id}`;
    case 'thread':
    default:
      // Use thread ID if in a thread, otherwise channel ID
      return message.channel.isThread()
        ? `thread-${message.channel.id}`
        : `channel-${message.channel.id}`;
  }
}

function cleanupSessions() {
  const maxAge = 2 * 60 * 60 * 1000; // 2 hours
  const now = Date.now();
  for (const [key, session] of sessions) {
    if (now - session.lastUsed > maxAge) {
      sessions.delete(key);
      log(`Session expired: ${key}`);
    }
  }
}

// Run cleanup every 30 minutes
setInterval(cleanupSessions, 30 * 60 * 1000);

// --- Discord Client ---
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ],
  partials: [Partials.Message, Partials.Channel],
});

// --- Helpers ---
function log(msg) {
  const ts = new Date().toISOString();
  console.log(`[${ts}] ${msg}`);
}

function splitMessage(text, maxLen = CONFIG.maxResponseLength) {
  if (!text || text.length === 0) return ['(no output)'];
  if (text.length <= maxLen) return [text];

  const parts = [];
  let remaining = text;

  while (remaining.length > 0) {
    if (remaining.length <= maxLen) {
      parts.push(remaining);
      break;
    }

    // Try to split at code block boundary
    let splitIdx = remaining.lastIndexOf('\n```\n', maxLen);
    if (splitIdx > maxLen * 0.3) {
      splitIdx += 4; // include the closing ```
    } else {
      // Try to split at newline
      splitIdx = remaining.lastIndexOf('\n', maxLen);
    }

    if (splitIdx < maxLen * 0.3) {
      // Try space
      splitIdx = remaining.lastIndexOf(' ', maxLen);
    }

    if (splitIdx < maxLen * 0.3) {
      // Hard split
      splitIdx = maxLen;
    }

    parts.push(remaining.slice(0, splitIdx));
    remaining = remaining.slice(splitIdx).trimStart();
  }

  return parts;
}

// Keep typing indicator alive during long operations
function startTypingLoop(channel) {
  const send = () => {
    channel.sendTyping().catch(() => {});
  };
  send();
  const interval = setInterval(send, 8000); // Discord typing lasts ~10s
  return () => clearInterval(interval);
}

function isAllowed(message) {
  if (CONFIG.allowedRoleIds.length === 0) return true;
  if (!message.member) return false;
  return CONFIG.allowedRoleIds.some((roleId) => message.member.roles.cache.has(roleId));
}

// --- Claude CLI ---
async function runClaude(prompt, sessionKey) {
  return new Promise((resolve, reject) => {
    const args = ['-p', prompt, '--output-format', 'text'];

    const session = sessions.get(sessionKey);
    if (session?.active) {
      args.push('--continue');
    }

    // Build env: inherit process.env but ensure CLAUDE_CODE_SIMPLE is not set
    const env = { ...process.env };
    delete env.CLAUDE_CODE_SIMPLE; // Breaks OAuth auth

    log(`Spawning: claude -p "${prompt.slice(0, 60)}..." ${session?.active ? '--continue' : ''} [session=${sessionKey}]`);

    const child = spawn(CONFIG.claudePath, args, {
      cwd: CONFIG.workDir,
      env,
      stdio: ['ignore', 'pipe', 'pipe'], // stdin MUST be 'ignore' (not pipe)
    });

    let stdout = '';
    let stderr = '';

    child.stdout.on('data', (data) => {
      stdout += data.toString();
    });
    child.stderr.on('data', (data) => {
      stderr += data.toString();
    });

    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      reject(new Error(`Claude CLI timed out after ${CONFIG.timeoutMs / 1000}s`));
    }, CONFIG.timeoutMs);

    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) {
        sessions.set(sessionKey, { active: true, lastUsed: Date.now() });
        resolve(stdout.trim() || '(no output)');
      } else {
        const errMsg = stderr.trim() || `Exit code ${code}`;
        log(`Claude error: ${errMsg}`);
        // Don't reject — return error as message so the user sees it
        resolve(`Error from Claude CLI:\n${errMsg.slice(0, 1500)}`);
      }
    });

    child.on('error', (err) => {
      clearTimeout(timer);
      if (err.code === 'ENOENT') {
        reject(new Error(`Claude CLI not found at "${CONFIG.claudePath}". Is it installed and in PATH?`));
      } else {
        reject(err);
      }
    });
  });
}

// --- Bot Commands ---
const COMMANDS = {
  '/reset': async (message) => {
    const key = getSessionKey(message);
    sessions.delete(key);
    await message.reply('Session reset. Next message starts a fresh conversation.');
  },

  '/status': async (message) => {
    const key = getSessionKey(message);
    const session = sessions.get(key);
    const lines = [
      `**Bridge Status**`,
      `Bot: online`,
      `Session: ${session?.active ? 'active' : 'none'}`,
      `Session mode: ${CONFIG.sessionMode}`,
      `Work dir: \`${CONFIG.workDir}\``,
      `Timeout: ${CONFIG.timeoutMs / 1000}s`,
      `Active sessions: ${sessions.size}`,
    ];
    await message.reply(lines.join('\n'));
  },

  '/sessions': async (message) => {
    if (sessions.size === 0) {
      await message.reply('No active sessions.');
      return;
    }
    const lines = ['**Active Sessions**'];
    for (const [key, session] of sessions) {
      const age = Math.round((Date.now() - session.lastUsed) / 60000);
      lines.push(`- \`${key}\` (${age}m ago)`);
    }
    await message.reply(lines.join('\n'));
  },

  '/help': async (message) => {
    const lines = [
      '**Discord → Claude Code Bridge**',
      '',
      'Send any message to chat with Claude Code.',
      '',
      '**Commands:**',
      '`/reset` — Reset conversation session',
      '`/status` — Show bridge status',
      '`/sessions` — List active sessions',
      '`/help` — Show this help',
    ];
    await message.reply(lines.join('\n'));
  },
};

// --- Event Handlers ---
client.on('ready', () => {
  log(`Bridge online as ${client.user.tag}`);
  log(`Watching channels: ${CONFIG.channelIds.join(', ')}`);
  log(`Session mode: ${CONFIG.sessionMode}`);
  log(`Work directory: ${CONFIG.workDir}`);
});

client.on('messageCreate', async (message) => {
  if (message.author.bot) return;
  if (!CONFIG.channelIds.includes(message.channel.id)) return;
  if (!isAllowed(message)) return;

  const prompt = message.content.trim();
  if (!prompt) return;

  // Handle commands
  const cmd = prompt.split(/\s/)[0].toLowerCase();
  if (COMMANDS[cmd]) {
    try {
      await COMMANDS[cmd](message);
    } catch (err) {
      log(`Command error: ${err.message}`);
    }
    return;
  }

  // Run Claude
  const stopTyping = startTypingLoop(message.channel);
  const sessionKey = getSessionKey(message);

  try {
    log(`[${message.author.username}] ${prompt.slice(0, 100)}${prompt.length > 100 ? '...' : ''}`);
    const response = await runClaude(prompt, sessionKey);

    const parts = splitMessage(response);
    for (const part of parts) {
      await message.reply(part);
    }
    log(`Response sent (${response.length} chars, ${parts.length} parts)`);
  } catch (err) {
    log(`Error: ${err.message}`);
    await message.reply(`Bridge error: ${err.message}`).catch(() => {});
  } finally {
    stopTyping();
  }
});

client.on('error', (err) => {
  log(`Discord client error: ${err.message}`);
});

// --- Graceful Shutdown ---
function shutdown(signal) {
  log(`Received ${signal}, shutting down...`);
  client.destroy();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

// --- Start ---
validateConfig();
log('Starting Discord → Claude Code Bridge...');
client.login(CONFIG.token).catch((err) => {
  console.error(`Discord login failed: ${err.message}`);
  process.exit(1);
});
