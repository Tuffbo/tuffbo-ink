import { useEffect, useState } from 'react'

/** Draws the link as a QR code on this device. The code is loaded only when it is needed. */
export function Qr({ text, label }: { text: string; label: string }) {
  const [code, setCode] = useState<{ size: number; path: string }>()
  useEffect(() => {
    let current = true
    void import('qrcode')
      .then(({ create }) => {
        const { size, data } = create(text, { errorCorrectionLevel: 'M' }).modules
        let path = ''
        for (let i = 0; i < size * size; i++)
          if (data[i]) path += `M${i % size} ${Math.floor(i / size)}h1v1h-1z`
        if (current) setCode({ size, path })
      })
      .catch(() => {})
    return () => {
      current = false
    }
  }, [text])
  if (!code) return null
  return (
    <svg
      className="qr"
      role="img"
      aria-label={label}
      viewBox={`-3 -3 ${code.size + 6} ${code.size + 6}`}
      shapeRendering="crispEdges"
    >
      <path d={code.path} fill="currentColor" />
    </svg>
  )
}
