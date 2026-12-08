const QRCODE_MODULE_URL = '/meetclip/app/client-qrcode.js'

export function QrCode({ value, size = 180 }) {
  const [qrcode, setQrcode] = React.useState(null)
  React.useEffect(() => {
    if (!value) return undefined
    let cancelled = false
    import(QRCODE_MODULE_URL).then((module) => {
      if (!cancelled) setQrcode(() => module.default)
    }).catch(() => {
      if (!cancelled) setQrcode(null)
    })
    return () => { cancelled = true }
  }, [value])
  const src = React.useMemo(() => {
    if (!value || !qrcode) return ''
    try {
      const qr = qrcode(0, 'M')
      qr.addData(value)
      qr.make()
      return qr.createDataURL(4, 8)
    } catch {
      return ''
    }
  }, [value])
  if (!src) return null
  return <img className="mc-qr" src={src} width={size} height={size} alt="QR" />
}
