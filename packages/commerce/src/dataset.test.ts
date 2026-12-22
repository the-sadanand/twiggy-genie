
import { describe, it, expect } from "vitest";
import fs from "node:fs";

type Restaurant = {
  id: string;
  is_open: boolean;
};

type Dish = {
  id: string;
  restaurant_id: string;
};

const read = <T,>(name: string): T =>
  JSON.parse(
    fs.readFileSync(
      new URL(`../../../data/normalized/${name}`, import.meta.url),
      "utf8"
    )
  ) as T;

describe("official Twiggy Genie v1 data integrity", () => {
  const files = ["restaurants.json", "dishes.json", "intents.json"];
  const hasOfficialDataset = files.every((name) =>
    fs.existsSync(new URL(`../../../data/normalized/${name}`, import.meta.url))
  );

  if (!hasOfficialDataset) {
    it.skip("requires the locally supplied normalized dataset, which is not redistributed");
    return;
  }

  const restaurants = read<Restaurant[]>("restaurants.json");
  const dishes = read<Dish[]>("dishes.json");
  const intents = read<unknown[]>("intents.json");

  it("preserves all 120 restaurant IDs", () => {
    expect(restaurants).toHaveLength(120);
    expect(restaurants[0].id).toBe("R001");
    expect(restaurants.at(-1)?.id).toBe("R120");
  });

  it("preserves all 3,000 dish IDs and D0001 mapping", () => {
    expect(dishes).toHaveLength(3000);
    expect(dishes[0].id).toBe("D0001");
    expect(dishes[0].restaurant_id).toBe("R001");
  });

  it("has 25 dishes per restaurant and no orphan references", () => {
    const counts = new Map<string, number>();

    for (const dish of dishes) {
      counts.set(
        dish.restaurant_id,
        (counts.get(dish.restaurant_id) ?? 0) + 1
      );
    }

    expect([...counts.values()].every((n) => n === 25)).toBe(true);

    expect(
      dishes.every((dish) =>
        restaurants.some(
          (restaurant) => restaurant.id === dish.restaurant_id
        )
      )
    ).toBe(true);
  });

  it("contains all 40 evaluation intents", () => {
    expect(intents).toHaveLength(40);
  });

  it("preserves closed restaurants as closed", () => {
    expect(restaurants.filter((restaurant) => !restaurant.is_open)).toHaveLength(9);
  });
});
