import type { ReactNode } from 'react'
import './site.css'
export const metadata = { title: 'TapX QR Rescue — Local Demo', description: 'Evidence-based recovery for damaged QR images. Local open-source demonstration.', robots: { index: false, follow: false } }
export default function Layout({ children }: { children: ReactNode }) { return <html lang="en"><body>{children}</body></html> }
