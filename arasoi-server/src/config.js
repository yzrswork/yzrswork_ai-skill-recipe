// 版番号と上限値。時間はすべてミリ秒。
export const PROTOCOL_VERSION = 1; // クライアントとの通信の形
export const STATE_VERSION = 1; // DO に保存する部屋の形。エンジンの RULES_VERSION を上げるときも一緒に上げる

export const MAX_MESSAGE_BYTES = 4096;
export const MAX_SOCKETS = 12; // 1部屋の同時接続（認証前を含む）
export const LOG_SIZE = 50; // 保存する公開ログの件数
export const NAME_LENGTH = 12;

// 環境変数で上書きできる値。本番は既定値のまま使い、ローカルのテストだけが短くする
const LIMITS = {
  TURN_MS: 90_000, // 自分の番
  REACT_MS: 60_000, // 守備・募集・寄付
  GRACE_MS: 90_000, // 切断から CPU 代打まで
  AUTH_MS: 5_000,
  CPU_MIN_MS: 600,
  CPU_MAX_MS: 1_200,
  LOBBY_MS: 30 * 60_000,
  GAME_MS: 6 * 3_600_000, // 開始から
  AFTER_MS: 2 * 3_600_000, // 終局から
  RATE_COUNT: 20, // RATE_MS の間に1接続が送れる数
  RATE_MS: 10_000,
  MAX_ROOMS: 50,
};

export const readLimits = env =>
  Object.fromEntries(Object.entries(LIMITS).map(([key, value]) => [key, Number(env[key] ?? value)]));
