# Discord → Claude Code Bridge

English | [日本語](README.ja.md)

Chat with [Claude Code](https://docs.anthropic.com/en/docs/claude-code) from Discord — on your phone, tablet, or anywhere Discord runs.

This bot listens on specified Discord channels and routes messages to the Claude Code CLI (`claude -p`), returning responses back to Discord.

## Why

Claude Code is a powerful CLI tool, but it's tied to your terminal. This bridge lets you:

- Use Claude Code from your phone via Discord
- Share a Claude Code session with your team
- Run Claude Code on a remote machine and interact via Discord

## Prerequisites

1. **Node.js** >= 18
2. **Claude Code CLI** installed and authenticated (`claude` command works in your terminal)
3. **Discord Bot** with Message Content Intent enabled

## Setup

### 1. Create a Discord Bot

1. Go to [Discord Developer Portal](https://discord.com/developers/applications)
2. Create a new application → Bot
3. Enable **Message Content Intent** under Bot → Privileged Gateway Intents
4. Copy the bot token
5. Invite the bot to your server with `Send Messages` and `Read Message History` permissions

### 2. Install

```bash
git clone https://github.com/YOUR_USER/discord-claude-bridge.git
cd discord-claude-bridge
npm install
```

### 3. Configure

```bash
cp .env.example .env
```

Edit `.env`:

```env
DISCORD_TOKEN=your-bot-token-here
CHANNEL_IDS=123456789012345678
```

To get a channel ID: enable Developer Mode in Discord settings, then right-click the channel → Copy Channel ID.

### 4. Run

```bash
npm start
```

## Configuration

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `DISCORD_TOKEN` | Yes | — | Discord bot token |
| `CHANNEL_IDS` | Yes | — | Comma-separated channel IDs to listen on |
| `CLAUDE_PATH` | No | `claude` | Path to Claude Code CLI binary |
| `WORK_DIR` | No | Current dir | Working directory Claude operates in |
| `SESSION_MODE` | No | `thread` | Session scoping: `thread`, `channel`, or `user` |
| `TIMEOUT_MS` | No | `300000` | CLI timeout in ms (default 5 min) |
| `ALLOWED_ROLE_IDS` | No | — | Restrict access to specific Discord roles |

## Commands

| Command | Description |
|---------|-------------|
| `/help` | Show available commands |
| `/reset` | Reset the current conversation session |
| `/status` | Show bridge status and config |
| `/sessions` | List all active sessions |

Any other message is sent directly to Claude Code.

## Session Modes

- **`thread`** (default) — Each Discord thread gets its own Claude session. Messages in the main channel share one session.
- **`channel`** — One session per channel. All users share the same conversation.
- **`user`** — Each user gets their own session, regardless of channel.

Sessions auto-expire after 2 hours of inactivity.

## Running as a Service (Linux/WSL)

Copy and edit the example systemd unit:

```bash
sudo cp systemd/discord-claude-bridge.service.example /etc/systemd/system/discord-claude-bridge.service
sudo nano /etc/systemd/system/discord-claude-bridge.service
# Update paths and user
sudo systemctl enable --now discord-claude-bridge
```

## Known Gotchas

| Issue | Cause | Fix |
|-------|-------|-----|
| "no stdin data received" | stdin set to `pipe` | stdin must be `'ignore'` (already handled) |
| "Not logged in" | `CLAUDE_CODE_SIMPLE=1` in env | Don't set this variable |
| "Not logged in" | `--bare` flag | Don't use `--bare` |
| Response cut off | Discord 2000-char limit | Responses are auto-split |

## License

MIT
