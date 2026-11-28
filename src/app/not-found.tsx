import Link from "next/link";

export default function NotFound() {
  return (
    <div className="grid min-h-dvh place-items-center px-4">
      <div className="max-w-sm text-center">
        <p className="ident text-ink-3">404</p>
        <h1 className="mt-2 text-xl font-semibold">This page doesn&apos;t exist</h1>
        <p className="mt-1 text-ink-2">The address may be mistyped, or the page has moved.</p>
        <Link href="/" className="mt-4 inline-block font-semibold text-scrub hover:underline">
          Go to your start page
        </Link>
      </div>
    </div>
  );
}
