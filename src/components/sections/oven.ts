import { BufferAttribute, BufferGeometry } from "three";
import type { Dish } from "./recipes";

type Plate = Record<string, BufferGeometry>;
type Made = { name: string; index: Uint16Array | Uint32Array; attributes: [string, Float32Array][] }[];
const ready: Partial<Record<Dish, Promise<Plate>>> = {};

/** Shapes a dish off the main thread, once. The brownie is used in two places. */
export function baked(dish: Dish) {
  return (ready[dish] ??= new Promise<Plate>((resolve, reject) => {
    const worker = new Worker(new URL("./oven.worker.ts", import.meta.url), { type: "module" });
    worker.onerror = () => reject(new Error(`Could not bake ${dish}`));
    worker.onmessage = ({ data }: MessageEvent<Made>) => {
      worker.terminate();
      resolve(
        Object.fromEntries(
          data.map(({ name, index, attributes }) => {
            const geometry = new BufferGeometry();
            geometry.setIndex(new BufferAttribute(index, 1));
            for (const [key, array] of attributes) geometry.setAttribute(key, new BufferAttribute(array, 3));
            return [name, geometry];
          }),
        ),
      );
    };
    worker.postMessage(dish);
  }));
}
