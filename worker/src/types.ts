export interface WorkerEnv extends Env {
  STORAGE?: R2Bucket
  ACCESS_CODE_HMAC_SECRET?: string
  R2_ACCOUNT_ID?: string
  R2_ACCESS_KEY_ID?: string
  R2_SECRET_ACCESS_KEY?: string
}
