import localFont from 'next/font/local'
import '../../../styles/presentation.css'

const alexandria = localFont({
  src: '../../../fonts/alexandria/Alexandria-VariableFont_wght.woff2',
  variable: '--font-presentation',
  display: 'swap',
  weight: '100 900',
})

export default function DayOnePresentationLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return <div className={alexandria.variable}>{children}</div>
}
