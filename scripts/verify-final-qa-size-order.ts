import assert from "node:assert/strict";
import type { Prisma } from "@prisma/client";
import { publicConfiguration } from "../src/lib/product-configuration";
import { syncProductSizes } from "../src/lib/product-size-admin";
import { getSizeVariants, sizeLabel } from "../src/lib/product-variants";

const small = { id: "c000000000000000000000001", value: "Маленький", valueEn: "Small", price: 250, displayPosition: 99 };
const medium = { id: "c000000000000000000000002", value: "Середній", valueEn: "Medium", price: 180, displayPosition: 50 };
const large = { id: "c000000000000000000000003", value: "Великий", valueEn: "Large", price: 100, displayPosition: 0 };
const customA = { ...small, id: "c000000000000000000000004", value: "Зірка", valueEn: "Star", displayPosition: 1 };
const customB = { ...small, id: "c000000000000000000000005", value: "Крапля", valueEn: "Drop", displayPosition: 2 };
const legacyGroup = (values: typeof small[]) => [{ name: "Size", values }];
const variants = (values: typeof small[]) => getSizeVariants(legacyGroup(values));

async function verify() {
  for (const [created, expected] of [
    [[large, medium, small], [small, medium, large]],
    [[large, small], [small, large]],
    [[medium, small], [small, medium]],
    [[small], [small]],
    [[customB, large, customA, small], [small, large, customA, customB]],
  ]) {
    const found = variants(created);
    assert.deepEqual(found.map(size => size.id), expected.map(size => size.id));
    assert.deepEqual(found.map(size => size.price), expected.map(size => size.price));
    assert.deepEqual(found.map(size => sizeLabel(size, "ua")), expected.map(size => size.value));
    assert.deepEqual(found.map(size => sizeLabel(size, "en")), expected.map(size => size.valueEn));
  }

  const named = (value: string, valueEn: string, displayPosition: number) => ({ ...small, id: value, value, valueEn, displayPosition });
  const extended = [
    named("Дуже маленька іграшка", "Extra‑Small Toy", 50),
    named("Маленький Кікі", "Little Kiki", 40),
    named("Дракон (середня модель)", "Dragon (Medium model)", 30),
    named("Великий Кікі", "Big Kiki", 20),
    named("Дуже велика іграшка", "Extra Large Toy", 10),
    named("Розмір моделі М", "Model M", 1),
    named("Кікінг", "Smallville", 2),
    named("Маленький дракон", "Large Dragon", 3),
    named("Мала або велика", "Toy", 4),
  ];
  assert.deepEqual(variants([...extended].reverse()).map(size => size.id), extended.map(size => size.id));
  assert.deepEqual(variants([
    named("велике ведмежа", "Large Bear", 0),
    named("мале ведмежа", "Small Bear", 2),
    named("середнє ведмежа", "Medium Bear", 1),
  ]).map(size => size.labelEn), ["Small Bear", "Medium Bear", "Large Bear"]);
  assert.deepEqual(variants([
    named("L", "", 0), named("S", "", 2), named("Ｍ", "", 1),
  ]).map(size => size.labelUa), ["S", "Ｍ", "L"]);
  assert.deepEqual(variants([
    named("Фігурка велика", "", 0), named("Модель", "Small Dragon", 2), named("Іграшка", "Medium Dragon", 1),
  ]).map(size => size.labelUa), ["Модель", "Іграшка", "Фігурка велика"]);

  const colors = [{ id: "a", value: "Pink", displayPosition: 5 }, { id: "b", value: "Blue", displayPosition: 0 }];
  const native = publicConfiguration({
    optionMode: "COLOR_SIZE", price: 100, options: [
      { name: "Size", id: "size", kind: "SIZE", values: [large, customB, medium, customA, small] },
      { name: "Color", id: "color", kind: "COLOR", values: colors },
    ],
    variants: [large, medium, small, customA, customB].map((value, index) => ({
      id: value.id, price: value.price, isAvailable: index !== 0,
      selections: [{ optionId: "size", valueId: value.id }, { optionId: "color", valueId: colors[index % colors.length].id }],
    })),
  });
  assert.deepEqual(native.values.map(option => option.id), ["b", "a", small.id, medium.id, large.id, customA.id, customB.id]);
  assert.equal(native.combinations[0].id, large.id);
  assert.equal(native.combinations[0].isAvailable, false);

  const saved = { ...customB };
  const tx = {
    productOption: { findMany: async () => [{ id: "size", name: "Size", values: [saved] }] },
    productOptionValue: {
      deleteMany: async () => {},
      update: async ({ where, data }: { where: { id: string }; data: { displayPosition?: number } }) => {
        assert.equal(where.id, saved.id);
        Object.assign(saved, data);
      },
    },
  } as unknown as Prisma.TransactionClient;
  await syncProductSizes(tx, "product", [{ id: saved.id, labelUa: saved.value, labelEn: saved.valueEn, price: saved.price, noteUa: "", noteEn: "", displayPosition: 0 }]);
  assert.deepEqual(variants([customA, saved]).map(size => size.id), [saved.id, customA.id]);
  console.log("PASS canonical, legacy, native, sparse and custom size order with unchanged prices, color ordering, IDs, availability and editor persistence mapping.");
}

verify().catch(error => { console.error(error); process.exitCode = 1; });
