import type { Metadata } from 'next';
import { Inter, JetBrains_Mono } from 'next/font/google';
import { WorkspaceProvider } from '@/components/shell/WorkspaceProvider';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'ClearPath Review — Marketing Compliance OS',
  description:
    'ClearPath Financial, LLC (NMLS #194820) — Institutional consumer finance marketing compliance review, live rate-card governance, affiliate drift monitoring, and Reg N/Z/B audit trail.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable}`}>
      <body className="min-h-screen bg-surface text-ink font-sans antialiased">
        <WorkspaceProvider>{children}</WorkspaceProvider>
      </body>
    </html>
  );
}
