# shukujitsu

内閣府公式「国民の祝日」CSV（`syukujitsu.csv`）を Cloudflare Workers + Hono + KV + Cron Triggers で毎日自動同期し、UTF-8 JSON / CSV として配信する日本の祝日 API です。

- 本番 URL: `https://shukujitsu.2-38.com`
- 認証不要・CORS 全開放（`Access-Control-Allow-Origin: *`）

## エンドポイント

| メソッド | パス | 説明 |
| --- | --- | --- |
| `GET` | `/` | 日本語ドキュメント HTML（`Accept: application/json` 指定時はエンドポイント一覧 JSON） |
| `GET` | `/v1/holidays`<br>`/v1/holidays.json` | 全期間の祝日一覧。`?from=YYYY-MM-DD`、`?to=YYYY-MM-DD`、`?format=array` に対応 |
| `GET` | `/v1/holidays/:year`<br>`/v1/holidays/:year.json` | 指定した西暦 4 桁の祝日一覧（例: `/v1/holidays/2026`）。`?format=array` に対応 |
| `GET` | `/v1/check` | 指定日（省略時は `Asia/Tokyo` の今日）の曜日・土日・祝日・営業日判定（`?date=YYYY-MM-DD`） |
| `GET` | `/v1/next` | 基準日（省略時は `Asia/Tokyo` の今日）以降の直近の祝日と残り日数（`?from=YYYY-MM-DD`） |
| `GET` | `/v1/meta` | 収録件数・期間・ETag・Last-Modified・最終同期日時などのメタ情報 |
| `GET` | `/v1/raw.csv` | UTF-8・ISO 日付形式（`date,name`）に変換済みの CSV |
| `GET` | `/health` | ヘルスチェック（`{ ok, count, syncedAt }`） |

日付・年パラメータが不正な場合（例: `2026-02-30` や 4 桁以外の年）は HTTP `400` を返します。

## 使用例（curl）

```bash
# 2026年の祝日一覧を取得
curl -s https://shukujitsu.2-38.com/v1/holidays/2026

# 期間指定・配列形式で取得
curl -s 'https://shukujitsu.2-38.com/v1/holidays?from=2026-04-01&to=2026-05-31&format=array'

# 特定日の祝日・営業日判定
curl -s 'https://shukujitsu.2-38.com/v1/check?date=2027-01-01'
# => {"date":"2027-01-01","dayOfWeek":"Fri","dayOfWeekJa":"金","isWeekend":false,"isHoliday":true,"holidayName":"元日","isBusinessDay":false}

# 次の祝日を取得
curl -s https://shukujitsu.2-38.com/v1/next

# メタ情報・UTF-8 CSV
curl -s https://shukujitsu.2-38.com/v1/meta
curl -s https://shukujitsu.2-38.com/v1/raw.csv | head -n 5
```

## アーキテクチャ

- **ランタイム**: Cloudflare Workers + [Hono](https://hono.dev/)（TypeScript）
- **ストレージ**: Workers KV（`SHUKUJITSU_KV` のキー `holidays:v1` に正規化済みデータを保存）
- **自動同期**: Cron Trigger により毎日 00:05 JST（`5 15 * * *` UTC）に内閣府 CSV を取得
  - `If-None-Match` / `If-Modified-Since` による条件付きリクエストを行い、`304 Not Modified` 時は既存データを保持しつつ `syncedAt` を更新
  - `200 OK` 時は `TextDecoder('shift_jis')` でデコードし、`YYYY-MM-DD` へゼロ埋め正規化・時系列ソートを実施
  - 取得件数が 500 件未満、または HTML エラーページ等の不正レスポンスを検知した場合は KV を上書きせずエラーとして保護
  - KV が空の状態で HTTP リクエストを受けた場合は自動的に初回同期を実行（コールドスタートフォールバック）
- **キャッシュ制御**:
  - 祝日一覧・年別・CSV・メタ情報・ドキュメント・日付明示 `/v1/check`: `public, max-age=3600, s-maxage=86400, stale-while-revalidate=86400`
  - 日付相対の `/v1/next`・デフォルト `/v1/check`: `public, max-age=300, s-maxage=300`

## 開発・デプロイ

```bash
npm install
npm run typecheck
npm test
npm run dev
npm run deploy
```

## データ出典

本 API の祝日データは、内閣府が公開している公式 CSV を利用しています。

- [内閣府「国民の祝日」について（syukujitsu.csv）](https://www8.cao.go.jp/chosei/shukujitsu/syukujitsu.csv)
