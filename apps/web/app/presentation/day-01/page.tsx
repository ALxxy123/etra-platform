import type { Metadata } from 'next'
import { PresentationEntry } from './PresentationEntry'

export const metadata: Metadata = {
  title: 'ETRA — اليوم الأول: من الفكرة إلى خطة منتج واضحة',
  description: 'عرض معسكر بناء المنتجات الرقمية بالذكاء الاصطناعي — اليوم الأول',
  icons: '/favicon.svg',
}

export default function DayOnePresentationPage() {
  return <PresentationEntry />
}
