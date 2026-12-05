import { Anatomy } from '../components/landing/anatomy/anatomy';
import { AnatomyMotion } from '../components/landing/anatomy/anatomy-motion';
import { Hero } from '../components/landing/hero';
import { LandingSections } from '../components/landing/sections/landing-sections';
import { SectionsMotion } from '../components/landing/sections/sections-motion';
import { LandingMotion } from '../components/motion/landing-motion';

export default function Home() {
  return (
    <main>
      <Hero />
      <Anatomy />
      <LandingSections />
      <LandingMotion />
      <AnatomyMotion />
      <SectionsMotion />
    </main>
  );
}
