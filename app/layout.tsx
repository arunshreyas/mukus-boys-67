import type { Metadata } from 'next'
import { ClerkProvider } from '@clerk/nextjs'
import { Geist, Geist_Mono } from 'next/font/google'
import './globals.css'

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
})

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
})

export const metadata: Metadata = {
  title: 'secured. — Examination integrity, engineered.',
  description: 'End-to-end assessment delivery built for high-stakes institutions.',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    // Some browsers add their own attributes to the document root before hydration.
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased dark`}
      suppressHydrationWarning={process.env.NODE_ENV === 'development'}
    >
      <body className="min-h-full flex flex-col bg-[#09090B] text-[#FAFAFA]">
        <ClerkProvider
          appearance={{
            variables: {
              colorBackground: '#111113',
              colorForeground: '#FAFAFA',
              colorMuted: '#18181B',
              colorMutedForeground: '#A1A1AA',
              colorInput: '#09090B',
              colorInputForeground: '#FAFAFA',
              colorPrimary: '#FAFAFA',
              colorPrimaryForeground: '#09090B',
              colorNeutral: '#FAFAFA',
              colorDanger: '#EF4444',
              borderRadius: '0.5rem',
            },
            elements: {
              card: 'bg-[#111113] border border-[#27272A] shadow-2xl',
              headerTitle: 'text-[#FAFAFA]',
              headerSubtitle: 'text-[#A1A1AA]',
              socialButtonsBlockButton:
                'bg-[#18181B] border-[#27272A] text-[#FAFAFA] hover:bg-[#1F1F23]',
              formFieldInput:
                'bg-[#09090B] border border-[#27272A] text-[#FAFAFA]',
              formFieldLabel: 'text-[#FAFAFA]',
              footerActionLink: 'text-[#FAFAFA] hover:text-[#A1A1AA]',
            },
          }}
        >
          {children}
        </ClerkProvider>
      </body>
    </html>
  )
}