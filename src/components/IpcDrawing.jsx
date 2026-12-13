import { useDrawingUrl } from '../lib/ipc/drawingUrl'

// <img> for a parts-catalogue drawing that may live in private storage.
export default function IpcDrawing({ src, alt, ...rest }) {
  const url = useDrawingUrl(src)
  if (!url) return null
  return <img src={url} alt={alt} {...rest} />
}
