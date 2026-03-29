# Discord → Claude Code Bridge

[English](README.md) | 日本語

[Claude Code](https://docs.anthropic.com/en/docs/claude-code) を Discord 経由で使えるブリッジBot。スマホ、タブレット、どこからでも Claude Code とチャットできます。

Discord チャンネルのメッセージを Claude Code CLI (`claude -p`) に中継し、レスポンスを Discord に返します。

## なぜ必要か

Claude Code は強力な CLI ツールですが、ターミナルに縛られます。このブリッジを使うと:

- スマホから Discord 経由で Claude Code が使える
- チームで Claude Code セッションを共有できる
- リモートマシンの Claude Code に Discord からアクセスできる

## 前提条件

1. **Node.js** >= 18
2. **Claude Code CLI** がインストール・認証済み（ターミナルで `claude` コマンドが動く状態）
3. **Discord Bot**（Message Content Intent を有効化）

## セットアップ

### 1. Discord Bot の作成

1. [Discord Developer Portal](https://discord.com/developers/applications) でアプリケーションを作成
2. Bot を追加
3. Bot → Privileged Gateway Intents で **Message Content Intent** を有効化
4. Bot トークンをコピー
5. `Send Messages` と `Read Message History` 権限でサーバーに招待

### 2. インストール

```bash
git clone https://github.com/toshisasak1/discord-claude-bridge.git
cd discord-claude-bridge
npm install
```

### 3. 設定

```bash
cp .env.example .env
```

`.env` を編集:

```env
DISCORD_TOKEN=your-bot-token-here
CHANNEL_IDS=123456789012345678
```

チャンネル ID の取得方法: Discord の設定で開発者モードを有効化 → チャンネルを右クリック → 「チャンネル ID をコピー」

### 4. 起動

```bash
npm start
```

## 設定項目

| 変数 | 必須 | デフォルト | 説明 |
|------|------|-----------|------|
| `DISCORD_TOKEN` | Yes | — | Discord Bot トークン |
| `CHANNEL_IDS` | Yes | — | 監視するチャンネル ID（カンマ区切り） |
| `CLAUDE_PATH` | No | `claude` | Claude Code CLI のパス |
| `WORK_DIR` | No | カレントディレクトリ | Claude の作業ディレクトリ |
| `SESSION_MODE` | No | `thread` | セッション単位: `thread`, `channel`, `user` |
| `TIMEOUT_MS` | No | `300000` | CLI タイムアウト（ミリ秒、デフォルト5分） |
| `ALLOWED_ROLE_IDS` | No | — | 使用を許可する Discord ロール ID |

## コマンド

| コマンド | 説明 |
|---------|------|
| `/help` | コマンド一覧を表示 |
| `/reset` | 会話セッションをリセット |
| `/status` | ブリッジの状態を表示 |
| `/sessions` | アクティブなセッション一覧 |

上記以外のメッセージはすべて Claude Code に送信されます。

## セッションモード

- **`thread`**（デフォルト）— Discord スレッドごとに独立したセッション。メインチャンネルは1つのセッションを共有。
- **`channel`** — チャンネルごとに1セッション。全ユーザーが同じ会話を共有。
- **`user`** — ユーザーごとに独立したセッション（チャンネル問わず）。

セッションは2時間操作がないと自動的に期限切れになります。

## サービスとして実行（Linux/WSL）

systemd ユニットファイルの例をコピーして編集:

```bash
sudo cp systemd/discord-claude-bridge.service.example /etc/systemd/system/discord-claude-bridge.service
sudo nano /etc/systemd/system/discord-claude-bridge.service
# パスとユーザー名を変更
sudo systemctl enable --now discord-claude-bridge
```

## 既知の注意点

| 問題 | 原因 | 対策 |
|------|------|------|
| "no stdin data received" | stdin が `pipe` になっている | stdin は `'ignore'` にする（対応済み） |
| "Not logged in" | 環境変数 `CLAUDE_CODE_SIMPLE=1` | この変数を設定しない |
| "Not logged in" | `--bare` フラグ | `--bare` を使わない |
| レスポンスが途切れる | Discord の2000文字制限 | 自動分割で対応済み |

## ライセンス

MIT
