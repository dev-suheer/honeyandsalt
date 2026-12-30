import { recipes, type Dish } from "./recipes";

self.onmessage = ({ data }: MessageEvent<Dish>) => {
  const made = Object.entries(recipes[data]()).map(([name, geometry]) => ({
    name,
    index: geometry.index!.array,
    attributes: ["position", "normal", "color"].filter((key) => geometry.attributes[key]).map((key) => [key, geometry.attributes[key].array] as const),
  }));
  self.postMessage(made);
};
