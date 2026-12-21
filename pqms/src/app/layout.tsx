import type { Metadata } from "next";
import "./globals.css";
import "./theme.css";
import "./finished-goods.css";
import "./user-access.css";
import "./certificates.css";
import "./raw-material-register.css";
import "./rm-inspection.css";
export const metadata: Metadata = {
  title: "PQMS · Premier Centre Group",
  description:
    "Premier Quality Management System. Incoming material quality, laboratory testing, approval and traceability for Plant A and Plant C.",
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" data-theme="dark" suppressHydrationWarning>
      <body>
        <script
          dangerouslySetInnerHTML={{
            __html: `try{var t=localStorage.getItem('pqms-theme');document.documentElement.dataset.theme=t==='light'?'light':'dark'}catch(e){}`,
          }}
        />
        {children}
      </body>
    </html>
  );
}
