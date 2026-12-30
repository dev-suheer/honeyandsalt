import { Header } from "@/components/Header";
import { Stage } from "@/components/Stage";
import { Tone } from "@/components/Tone";
import { Bite } from "@/components/sections/Bite";
import { Brownies } from "@/components/sections/Brownies";
import { Drip } from "@/components/sections/Drip";
import { Visit } from "@/components/sections/Visit";

export default function Home() {
  return (
    <>
      <Header />
      <main>
        <Stage />
        <Bite />
        <Brownies />
        <Visit />
      </main>
      <footer data-tone="dark" className="footer">
        <Drip from="#47161c" to="#47161c" shine="#e9b9a8" />
        <p>Unofficial concept by Suheer Zahid</p>
      </footer>
      <Tone />
    </>
  );
}
