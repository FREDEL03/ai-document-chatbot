"use client";

import { useState } from "react";
import { ArrowRight, Menu, X, FileText } from "lucide-react";

const FEATURES = [
  { title: "Page citations", desc: "Every answer links back to the page it came from. Click a source to open the document at that page." },
  { title: "Many file types", desc: "PDF, Word, Excel, CSV, PowerPoint, images and text. Scanned pages are read with OCR." },
  { title: "Webpages", desc: "Paste a URL and ask questions about the article as if you had uploaded it." },
  { title: "Voice questions", desc: "Speak your question. Falls back to recording when your browser's speech service is blocked." },
  { title: "English or Filipino", desc: "Choose the language of the answers, or let it follow how you ask." },
  { title: "Sharing and library", desc: "Send a read-only link to a chat. Reuse earlier uploads from your tagged library." },
];

const STEPS = [
  { title: "Upload", desc: "Add up to 5 files or paste a link. They are stored under your account only." },
  { title: "Index", desc: "The text is split into passages and embedded so the relevant ones can be found quickly." },
  { title: "Ask", desc: "Gemini answers from those passages and cites the page, so you can check each claim." },
];

type LandingPageProps = {
  onGetStarted: () => void;
  onLoginClick: () => void;
};

const primaryBtn =
  "rounded-md bg-accent hover:bg-accent-hover text-white font-medium cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const ghostBtn =
  "rounded-md text-muted hover:text-foreground hover:bg-surface cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";

export function LandingPage({ onGetStarted, onLoginClick }: LandingPageProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <div className="h-dvh overflow-y-auto overflow-x-hidden bg-background text-foreground flex flex-col font-sans selection:bg-accent/20">
      <header className="sticky top-0 z-40 w-full border-b border-border bg-background">
        <div className="max-w-5xl mx-auto h-14 px-4 sm:px-6 flex items-center justify-between">
          <span className="flex items-center gap-2 font-semibold text-base text-heading tracking-tight"><img src="/logo.svg" alt="" className="w-7 h-7" />DocuChat AI</span>

          <div className="hidden md:flex items-center gap-2">
            <a href="#features" className={`${ghostBtn} px-3 py-2 text-sm`}>Features</a>
            <button onClick={onLoginClick} className={`${ghostBtn} px-3 py-2 text-sm`}>Sign in</button>
            <button onClick={onGetStarted} className={`${primaryBtn} px-4 py-2 text-sm`}>Get started</button>
          </div>

          <div className="flex md:hidden items-center gap-2">
            <button onClick={onGetStarted} className={`${primaryBtn} text-xs px-3 py-2`}>Get started</button>
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              aria-label={mobileMenuOpen ? "Close menu" : "Open menu"}
              aria-expanded={mobileMenuOpen}
              className={`${ghostBtn} p-2 border border-border`}
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden border-t border-border bg-background px-4 py-2 flex flex-col">
            <button
              onClick={() => {
                setMobileMenuOpen(false);
                onLoginClick();
              }}
              className="text-left py-3 text-sm text-foreground cursor-pointer"
            >
              Sign in
            </button>
            <button
              onClick={() => {
                setMobileMenuOpen(false);
                onGetStarted();
              }}
              className={`${primaryBtn} py-3 text-sm mb-2`}
            >
              Create account
            </button>
          </div>
        )}
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-12 sm:py-20">
        <section className="max-w-3xl">
          <h1 style={{ animationDelay: "0ms" }} className="fade-up text-4xl sm:text-5xl lg:text-6xl font-semibold tracking-tight text-heading leading-[1.1]">
            Ask your documents, get answers with page numbers.
          </h1>
          <p style={{ animationDelay: "100ms" }} className="fade-up mt-5 text-base sm:text-lg text-muted max-w-2xl leading-relaxed">
            Upload PDFs, Word files, spreadsheets, slides, images or a webpage link. Type or speak a question and see which page the answer came from.
          </p>
          <div style={{ animationDelay: "200ms" }} className="fade-up mt-8 flex flex-col sm:flex-row gap-3">
            <button onClick={onGetStarted} className={`${primaryBtn} px-6 py-3 text-base inline-flex items-center justify-center gap-2`}>
              Start chatting <ArrowRight className="w-4 h-4" />
            </button>
            <button
              onClick={onLoginClick}
              className="px-6 py-3 rounded-md border border-border bg-card hover:bg-surface text-foreground text-base cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              Sign in
            </button>
          </div>
          <p style={{ animationDelay: "300ms" }} className="fade-up mt-4 text-sm text-muted">
            Free to use. Your files are only visible to your account.
          </p>
        </section>

        {/* Demo of the real chat UI */}
        <div
          style={{ animationDelay: "400ms" }}
          className="fade-up mt-14 sm:mt-16 w-full max-w-3xl rounded-lg bg-card border border-border text-left overflow-hidden"
          aria-label="Example conversation"
        >
          <div className="flex items-center gap-2 px-4 py-2.5 border-b border-border text-xs text-muted min-w-0">
            <FileText className="w-3.5 h-3.5 shrink-0" aria-hidden />
            <span className="truncate">Quarterly_Financial_Report_2026.pdf</span>
          </div>

          <div className="p-4 space-y-4 text-sm min-h-[250px] sm:min-h-[220px]">
            <div className="flex justify-end fade-up" style={{ animationDelay: "0.4s" }}>
              <div className="bg-user-bubble text-foreground px-3.5 py-2 rounded-lg max-w-[85%]">
                What drove Q3 revenue growth, according to page 4?
              </div>
            </div>
            <div className="flex gap-1 demo-dots" style={{ animationDelay: "1.1s" }} aria-hidden>
              <span className="w-1.5 h-1.5 rounded-full bg-muted animate-bounce" />
              <span className="w-1.5 h-1.5 rounded-full bg-muted animate-bounce [animation-delay:150ms]" />
              <span className="w-1.5 h-1.5 rounded-full bg-muted animate-bounce [animation-delay:300ms]" />
            </div>
            <div className="fade-up -mt-6 max-w-[92%] leading-relaxed space-y-2" style={{ animationDelay: "2.3s" }}>
              <p>Section 3.2 on page 4 attributes the 28% year-over-year growth to two things:</p>
              <ul className="list-disc pl-5 space-y-1 text-muted">
                <li><strong className="text-foreground font-medium">Enterprise cloud expansion:</strong> $4.2M in new ARR.</li>
                <li><strong className="text-foreground font-medium">Operational efficiency:</strong> server maintenance costs fell 14%.</li>
              </ul>
              <span
                className="fade-up inline-flex max-w-full items-center gap-1 px-2 py-0.5 rounded-md border border-border bg-surface text-accent-strong text-xs"
                style={{ animationDelay: "3s" }}
              >
                <FileText className="w-3 h-3 shrink-0" aria-hidden />
                <span className="truncate">Quarterly_Financial_Report_2026.pdf · p.4</span>
              </span>
            </div>
          </div>
        </div>

        <section id="features" className="reveal mt-20 sm:mt-28 scroll-mt-20">
          <h2 className="text-2xl sm:text-3xl font-semibold text-heading tracking-tight">What it does</h2>
          <dl className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-x-10">
            {FEATURES.map(({ title, desc }) => (
              <div key={title} className="py-5 border-t border-border">
                <dt className="text-base font-medium text-heading">{title}</dt>
                <dd className="mt-1 text-sm text-muted leading-relaxed">{desc}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="reveal mt-20 sm:mt-28">
          <h2 className="text-2xl sm:text-3xl font-semibold text-heading tracking-tight">How it works</h2>
          <ol className="mt-8 grid grid-cols-1 md:grid-cols-3 gap-x-10">
            {STEPS.map(({ title, desc }, i) => (
              <li key={title} className="py-5 border-t border-border">
                <span className="text-xs text-muted font-mono">0{i + 1}</span>
                <h3 className="mt-1 text-base font-medium text-heading">{title}</h3>
                <p className="mt-1 text-sm text-muted leading-relaxed">{desc}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="reveal mt-20 sm:mt-28 border-t border-border pt-10">
          <h2 className="text-2xl sm:text-3xl font-semibold text-heading tracking-tight">Try it with one file.</h2>
          <p className="mt-2 text-muted">Make a free account and ask your first question in a minute.</p>
          <button onClick={onGetStarted} className={`${primaryBtn} mt-6 px-6 py-3 text-base inline-flex items-center gap-2`}>
            Get started <ArrowRight className="w-4 h-4" />
          </button>
        </section>
      </main>

      <footer className="py-6 border-t border-border text-center text-xs text-muted px-4">
        © {new Date().getFullYear()} DocuChat AI. Built with Gemini and Supabase.
      </footer>
    </div>
  );
}
