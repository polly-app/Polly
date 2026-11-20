// The design document of the UI Studio: one file per design item, edited by the user in the
// design editor and by agents through tools. Pure types, shared by the editor and mirrored by the
// backend (`backend/src/polly_backend/departments/design/model.py`).
//
// Nodes live in one flat map; each knows its parent (a page or a frame/group) and frames and
// groups list their children back to front. Positions are pixels relative to the parent's
// top-left corner. Colours are lowercase `#rrggbb` or `#rrggbbaa`.

export const SCHEMA = 1;

export type NodeType = "frame" | "group" | "rect" | "ellipse" | "line" | "text" | "image" | "vector";

export type Stop = { at: number; color: string };

export type SolidPaint = { type: "solid"; color: string; opacity: number; visible: boolean };
/** `angle` in degrees, CSS convention: 0 points up, 90 to the right. */
export type LinearPaint = { type: "linear"; angle: number; stops: Stop[]; opacity: number; visible: boolean };
export type RadialPaint = { type: "radial"; stops: Stop[]; opacity: number; visible: boolean };
export type ImagePaint = { type: "image"; asset: string; fit: ImageFit; visible: boolean };
export type Paint = SolidPaint | LinearPaint | RadialPaint | ImagePaint;

export type ImageFit = "cover" | "contain" | "fill" | "tile";

export type Stroke = { color: string; width: number; align: "inside" | "center" | "outside"; dashed: boolean };

export type ShadowEffect = { type: "drop-shadow" | "inner-shadow"; x: number; y: number; blur: number; spread: number; color: string; visible: boolean };
export type BlurEffect = { type: "layer-blur" | "background-blur"; blur: number; visible: boolean };
export type Effect = ShadowEffect | BlurEffect;

/** One radius, or four corners: top-left, top-right, bottom-right, bottom-left. */
export type Radius = number | [number, number, number, number];

export type LayoutMode = "none" | "row" | "column";
export type Layout = {
  mode: LayoutMode;
  gap: number;
  /** top, right, bottom, left */
  padding: [number, number, number, number];
  /** Cross axis. */
  align: "start" | "center" | "end" | "stretch";
  /** Main axis. */
  justify: "start" | "center" | "end" | "space-between";
  wrap: boolean;
};

/**
 * How a node is sized on each axis. `hug` fits the content (a frame with auto layout, or text);
 * `fill` takes the free space of an auto-layout parent. Where a value cannot apply (hug on a
 * rectangle, fill outside auto layout) it reads as fixed.
 */
export type SizeMode = "fixed" | "hug" | "fill";
export type Sizing = { h: SizeMode; v: SizeMode };

type Base = {
  id: string;
  name: string;
  /** A page id, or the id of a frame or group. */
  parent: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Degrees about the centre, in (-180, 180]. */
  rotation: number;
  /** Mirrored left to right, and top to bottom, about the centre (after rotation). Groups do not flip. */
  flipX: boolean;
  flipY: boolean;
  visible: boolean;
  locked: boolean;
  opacity: number;
  /** Size per axis (see `Sizing`). */
  sizing: Sizing;
  /** In an auto-layout parent: taken out of the flow and placed by x and y. */
  absolute: boolean;
  effects: Effect[];
};

export type FrameNode = Base & {
  type: "frame";
  children: string[];
  fills: Paint[];
  stroke: Stroke | null;
  radius: Radius;
  clip: boolean;
  layout: Layout;
};

export type GroupNode = Omit<Base, "effects" | "flipX" | "flipY"> & { type: "group"; children: string[] };

export type RectNode = Base & { type: "rect"; fills: Paint[]; stroke: Stroke | null; radius: Radius };
export type EllipseNode = Base & { type: "ellipse"; fills: Paint[]; stroke: Stroke | null };
export type LineNode = Base & { type: "line"; stroke: Stroke | null; arrowStart: "none" | "arrow"; arrowEnd: "none" | "arrow" };

export type TextNode = Base & {
  type: "text";
  text: string;
  fills: Paint[];
  font: string;
  size: number;
  weight: number;
  italic: boolean;
  /** Pixels; 0 is automatic. */
  lineHeight: number;
  letterSpacing: number;
  align: "left" | "center" | "right" | "justify";
  valign: "top" | "middle" | "bottom";
  decoration: "none" | "underline" | "strike";
  case: "none" | "upper" | "lower" | "title";
};

export type ImageNode = Base & { type: "image"; asset: string; fit: Exclude<ImageFit, "tile">; stroke: Stroke | null; radius: Radius };

/** "current" in a path colour means the node's `color`. */
export type VectorPath = {
  d: string;
  fill: string;
  stroke: string;
  strokeWidth: number;
  cap: "butt" | "round" | "square";
  join: "miter" | "round" | "bevel";
  fillRule: "nonzero" | "evenodd";
};
export type VectorNode = Base & { type: "vector"; viewBox: [number, number, number, number]; paths: VectorPath[]; color: string };

export type DesignNode = FrameNode | GroupNode | RectNode | EllipseNode | LineNode | TextNode | ImageNode | VectorNode;
export type ParentNode = FrameNode | GroupNode;
/** A node's fields without some keys, per node type. */
export type NodeWithout<K extends PropertyKey> = DesignNode extends infer T ? (T extends unknown ? Omit<T, K> : never) : never;

export type Page = { id: string; name: string; background: string; children: string[] };

export type Reference = {
  id: string;
  kind: "image" | "link" | "design";
  title: string;
  note: string;
  /** An image reference's asset. */
  asset?: string;
  /** A link, kept as text and never fetched. */
  url?: string;
  /** A design item. */
  itemId?: string;
};

export type DesignDoc = {
  schema: typeof SCHEMA;
  name: string;
  pages: Page[];
  nodes: Record<string, DesignNode>;
  references: Reference[];
};

/** A node as a `create` op may give it: any fields, children nested as nodes. */
export type NodeInput = Partial<Omit<DesignNode, "children" | "parent">> & { type: NodeType; children?: NodeInput[] } & Record<string, unknown>;

export type Op =
  | { op: "create"; parent: string; index?: number; node: NodeInput }
  | { op: "update"; id: string; set: Record<string, unknown> }
  | { op: "delete"; id: string }
  | { op: "move"; id: string; parent: string; index?: number }
  /** Sets the whole order of a parent's children; `children` must be the same ids. */
  | { op: "reorder"; parent: string; children: string[] }
  | { op: "page.create"; page: Partial<Page>; index?: number }
  | { op: "page.update"; id: string; set: Partial<Pick<Page, "name" | "background">> }
  | { op: "page.delete"; id: string }
  | { op: "page.move"; id: string; index: number }
  | { op: "ref.add"; ref: Partial<Reference> & { kind: Reference["kind"] }; index?: number }
  | { op: "ref.update"; id: string; set: Partial<Omit<Reference, "id" | "kind">> }
  | { op: "ref.remove"; id: string }
  | { op: "doc.update"; set: { name?: string } };

/** Who made a change, as events carry it. */
export type Author = { kind: "user" | "agent"; id: string; name: string };
