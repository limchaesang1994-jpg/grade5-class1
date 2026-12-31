import type { Metadata } from "next";
import { Gaegu } from "next/font/google";
import "./globals.css";
import { ClientProviders } from "@/components/ClientProviders";

const gaegu = Gaegu({
  weight: ["400", "700"],
  subsets: ["latin"],
  variable: "--font-gaegu",
});

export const metadata: Metadata = {
  title: "5학년 1반 오픈채팅방",
  description: "2026학년도 5학년 1반 홈페이지는 종료되었습니다. 오픈채팅방만 운영합니다.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko">
      <body className={gaegu.variable}>
        <ClientProviders>{children}</ClientProviders>
      </body>
    </html>
  );
}
