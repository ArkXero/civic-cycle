import Link from 'next/link'
import Image from 'next/image'
import { APP_NAME } from '@/lib/constants'
import { ACTIVE_SCHOOL_DISTRICTS } from '@/lib/school-districts'

export function Footer() {
  const currentYear = new Date().getFullYear()

  return (
    <footer className="bg-[#0A1E24] border-t border-[rgba(26,138,154,0.2)] dark:bg-sidebar dark:border-border">
      <div className="max-w-[1200px] mx-auto px-6 py-14">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-10 mb-12">

          {/* About */}
          <div>
            <div className="flex items-center gap-2.5 mb-4">
              <Image
                src="/favicon.png"
                alt=""
                width={26}
                height={26}
                aria-hidden="true"
                unoptimized
                className="rounded-md"
              />
              <span
                className="text-[15px] font-extrabold tracking-[-0.02em] text-[#F4F8F9]"
              >
                {APP_NAME}
              </span>
            </div>
            <p
              className="text-[13.5px] leading-relaxed"
              style={{
                color: 'rgba(244,248,249,0.45)',
                fontFamily: 'var(--font-body-var), ui-sans-serif, system-ui, sans-serif',
              }}
            >
              Helping residents stay informed about school board decisions
              through AI-powered meeting summaries.
            </p>
          </div>

          {/* Quick Links */}
          <div>
            <p
              className="text-[10px] font-bold tracking-[0.18em] uppercase mb-4"
              style={{
                color: 'rgba(244,248,249,0.35)',
                fontFamily: 'var(--font-body-var), ui-sans-serif, system-ui, sans-serif',
              }}
            >
              Quick Links
            </p>
            <ul className="space-y-2.5">
              {[
                { href: '/meetings', label: 'Browse Meetings' },
                { href: '/alerts', label: 'Set Up Alerts' },
                { href: '/search', label: 'Search' },
              ].map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    className="text-[13.5px] transition-colors hover:text-[#F4F8F9]"
                    style={{
                      color: 'rgba(244,248,249,0.5)',
                      fontFamily: 'var(--font-body-var), ui-sans-serif, system-ui, sans-serif',
                    }}
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Official Sources */}
          <div>
            <p
              className="text-[10px] font-bold tracking-[0.18em] uppercase mb-4"
              style={{
                color: 'rgba(244,248,249,0.35)',
                fontFamily: 'var(--font-body-var), ui-sans-serif, system-ui, sans-serif',
              }}
            >
              Official Sources
            </p>
            <ul className="space-y-2.5">
              {ACTIVE_SCHOOL_DISTRICTS.map((district) => ({
                href: district.sourceUrl(),
                label: `${district.uiLabel} BoardDocs`,
              })).map((link) => (
                <li key={link.href}>
                  <a
                    href={link.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[13.5px] transition-colors hover:text-[#F4F8F9]"
                    style={{
                      color: 'rgba(244,248,249,0.5)',
                      fontFamily: 'var(--font-body-var), ui-sans-serif, system-ui, sans-serif',
                    }}
                  >
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Bottom bar */}
        <div
          className="pt-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 border-t border-[rgba(26,138,154,0.15)] dark:border-white/10"
        >
          <div className="space-y-2">
            <p
              className="text-[12px]"
              style={{
                color: 'rgba(244,248,249,0.3)',
                fontFamily: 'var(--font-body-var), ui-sans-serif, system-ui, sans-serif',
              }}
            >
              © {currentYear} {APP_NAME}. Built by a TJHSST student for local communities.
            </p>
            <Link
              href="/privacy"
              className="text-[12px] transition-colors hover:text-[#F4F8F9]"
              style={{
                color: 'rgba(244,248,249,0.4)',
                fontFamily: 'var(--font-body-var), ui-sans-serif, system-ui, sans-serif',
              }}
            >
              Privacy Policy
            </Link>
          </div>
          <div className="flex items-center gap-4">
            <a
              href="https://github.com/ArkXero/civic-cycle"
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Civic Cycle on GitHub"
              className="rounded-sm text-[#F4F8F9] transition-opacity hover:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
            >
              <svg viewBox="0 0 1024 1024" className="size-5" fill="currentColor" aria-hidden="true">
                <path fillRule="evenodd" clipRule="evenodd" d="M512 0C229.12 0 0 229.12 0 512c0 226.56 146.56 417.92 350.08 485.76 25.6 4.48 35.2-10.88 35.2-24.32 0-12.16-.64-52.48-.64-95.36-128.64 23.68-161.92-31.36-172.16-60.16-5.76-14.72-30.72-60.16-52.48-72.32-17.92-9.6-43.52-33.28-.64-33.92 40.32-.64 69.12 37.12 78.72 52.48 46.08 77.44 119.68 55.68 149.12 42.24 4.48-33.28 17.92-55.68 32.64-68.48-113.92-12.8-232.96-56.96-232.96-252.8 0-55.68 19.84-101.76 52.48-137.6-5.12-12.8-23.04-65.28 5.12-135.68 0 0 42.88-13.44 140.8 52.48 40.96-11.52 84.48-17.28 128-17.28s87.04 5.76 128 17.28c97.92-66.56 140.8-52.48 140.8-52.48 28.16 70.4 10.24 122.88 5.12 135.68 32.64 35.84 52.48 81.28 52.48 137.6 0 196.48-119.68 240-233.6 252.8 18.56 16 34.56 46.72 34.56 94.72 0 68.48-.64 123.52-.64 140.8 0 13.44 9.6 29.44 35.2 24.32C877.44 929.92 1024 737.92 1024 512 1024 229.12 794.88 0 512 0" />
              </svg>
            </a>
            <a
              href="https://www.instagram.com/civiccycle.app?utm_source=ig_web_button_share_sheet&amp;jplx=ZDNlZDc0MzIxNw=="
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Civic Cycle on Instagram"
              className="rounded-sm transition-opacity hover:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
            >
              <svg viewBox="0 0 24 24" className="size-5" fill="none" aria-hidden="true">
                <defs>
                  <linearGradient id="footer-instagram-gradient" x1="2" y1="24" x2="22" y2="0" gradientUnits="userSpaceOnUse">
                    <stop stopColor="#ffcc00" />
                    <stop offset="0.45" stopColor="#fe0657" />
                    <stop offset="1" stopColor="#780cff" />
                  </linearGradient>
                </defs>
                <rect width="24" height="24" rx="6" fill="url(#footer-instagram-gradient)" />
                <rect x="4.25" y="4.25" width="15.5" height="15.5" rx="4.5" stroke="white" strokeWidth="1.75" />
                <circle cx="12" cy="12" r="3.75" stroke="white" strokeWidth="1.75" />
                <circle cx="17.25" cy="6.75" r="1" fill="white" />
              </svg>
            </a>
          </div>
          <p
            className="text-[11.5px]"
            style={{
              color: 'rgba(244,248,249,0.2)',
              fontFamily: 'var(--font-body-var), ui-sans-serif, system-ui, sans-serif',
            }}
          >
            Independent project — not affiliated with the listed school systems or BoardDocs.
          </p>
        </div>
      </div>
    </footer>
  )
}
