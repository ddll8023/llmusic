/**
 * 统一 API 客户端
 * 职责：集中创建 Axios 实例与业务错误类型，各 API 模块只声明自身模块路径与响应拦截逻辑。
 */
import axios from 'axios'
import type { AxiosInstance } from 'axios'

/** 业务错误：携带后端错误码，供调用方按 code 分流处理 */
export class ApiError extends Error {
  code: number
  constructor(code: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.code = code
  }
}

/** 创建指向后端指定模块路径的客户端 */
export function createApiClient(basePath: string, timeout: number): AxiosInstance {
  return axios.create({
    baseURL: `${__BACKEND_BASE_URL__}${basePath}`,
    timeout,
    headers: { 'Content-Type': 'application/json' },
  })
}
