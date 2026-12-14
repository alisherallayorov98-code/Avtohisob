export class SavdoError extends Error {
  statusCode: number
  /** Mashina o'qiydigan kod (masalan BELOW_COST, CREDIT_LIMIT) — frontend tasdiq so'rab qayta yuboradi */
  code?: string
  constructor(message: string, statusCode = 400, code?: string) {
    super(message)
    this.statusCode = statusCode
    this.code = code
  }
}
