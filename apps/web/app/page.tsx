import { Hero } from '../components/landing/hero';
import { LandingSections } from '../components/landing/sections/landing-sections';
import { SectionsMotion } from '../components/landing/sections/sections-motion';
import { LandingMotion } from '../components/motion/landing-motion';

export default function Home() {
  return (
    <main>
      <Hero />
      <LandingSections />
      <LandingMotion />
      <SectionsMotion />
    </main>
  );
}
