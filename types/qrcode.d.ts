declare module 'qrcode' {
  export type QRCodeRenderOptions = {
    errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H'
    margin?: number
    width?: number
    color?: { dark?: string; light?: string }
  }
  export function create(text: string, options?: {
    version?: number
    errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H'
    maskPattern?: number
  }): { modules: { size: number; data: Uint8Array; reservedBit: Uint8Array } }
  export function toDataURL(text: string, options?: QRCodeRenderOptions): Promise<string>
  export function toString(text: string, options: QRCodeRenderOptions & { type: 'svg' }): Promise<string>
  const qr: { create: typeof create; toDataURL: typeof toDataURL; toString: typeof toString }
  export default qr
}
