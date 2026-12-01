import { addressUrl, deployment, short } from "../lib/deployment";

export function Footer() {
  return (
    <footer className="border-t border-white/10">
      <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-4 px-5 py-8 text-[13px] text-dim md:px-8">
        <span>Testnet prototype on Unichain Sepolia. Mock tokens. Not investment advice; returns are hypothetical.</span>
        <span>
          Hook{" "}
          <a href={addressUrl(deployment.pensionHook)} target="_blank" rel="noreferrer" className="font-mono">
            {short(deployment.pensionHook)}
          </a>{" "}
          · <span className="text-good">verified</span>
        </span>
      </div>
    </footer>
  );
}
