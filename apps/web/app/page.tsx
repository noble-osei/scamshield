import { coreVersion } from '@scamshield/core';

export default function Home() {
  return (
    <main>
      <h1>ScamShield</h1>
      <p>core v{coreVersion()}</p>
    </main>
  );
}
