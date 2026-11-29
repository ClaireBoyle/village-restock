import type { PlacementView } from './restock-logic';

// Hangers in the order staff see them as they face the Gold Class Bar wall.
const wall = [
  /peanut.*m&m|m&m.*peanut/,
  /snickers.*pods|pods.*snickers/,
  /^maltesers?(?: original| milk chocolate)?(?: hang ?bag)?$/,
  /^(?!.*(?:sour|berry|tropical)).*skittles/,
  /party mix/,
  /mars.*pods|pods.*mars/,
  /reese.*mini/,
  /crisp.*m&m|m&m.*crisp/,
  /milk.*m&m|m&m.*milk/,
  /malteser.*strawberry/,
  /reese.*pieces/,
  /snakes/,
  /sour patch/,
  /skittles.*sour|sour.*skittles/,
];

export function barConfectionWall(rows: PlacementView[]): PlacementView[] {
  const hangers: PlacementView[][] = wall.map(() => []);
  const drawer: PlacementView[] = [];
  const other: PlacementView[] = [];
  const popcorn: PlacementView[] = [];
  let heading = '';
  for (const row of rows) {
    if (row.heading) heading = row.heading.toLowerCase();
    const name = row.productName.toLowerCase().replace(/[’']/g, '').replace(/\b\d+(?:\.\d+)?\s*g\b/g, '').replace(/\s*[-–()]\s*/g, ' ').replace(/\s+/g, ' ').trim();
    const hanger = wall.findIndex(pattern => pattern.test(name));
    if (hanger >= 0) hangers[hanger].push(row);
    else if (/popcorn|fairy floss/.test(name)) popcorn.push(row);
    else if (/nerds|pringles|smiths|twisties|doritos|thins|chips|chocolate bar|\b(?:mars|snickers)\b/.test(name) || /chocolate bars|chips|crisps|drawer/.test(heading)) drawer.push(row);
    else other.push(row);
  }
  const section = (items: PlacementView[], heading: string) =>
    items.map((row, i) => ({ ...row, heading: i === 0 ? heading : null }));
  return [
    ...section(hangers.slice(0, 7).flat(), 'Hangbags · Top row'),
    ...section(hangers.slice(7).flat(), 'Hangbags · Bottom row'),
    ...section(drawer, 'Confection drawer'),
    ...section(other, 'Other confection'),
    ...popcorn.map((row, i) => i === 0 && !row.heading ? { ...row, heading: 'Popcorn & Fairy Floss' } : row),
  ];
}
