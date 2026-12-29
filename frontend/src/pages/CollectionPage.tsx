// Sparks: the player's characters, packs, the weekly shop and the character maker.
import { Coins } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../api/client";
import { COLOR_NAMES, EYES, HATS, SHAPES, Spark } from "../components/Spark";
import { plural, usePageTitle } from "../components/ui";

interface Character { id: string; name: string; look: string; rarity: "common" | "rare" | "epic" | "legendary"; pack: string }
interface Collection {
  tokens: number; look: string; title: string; banner: string; earnedToday: number; dailyCap: number;
  owned: { item: string; count: number }[]; sparks: Character[]; starters: string[];
  packs: { id: string; name: string; price: number }[];
  shop: { endsAt: number; items: { id: string; name: string; kind: "title" | "banner" | "limited"; price: number; look: string }[] };
  customPrice: number; sellPrice: Record<string, number>;
  drawn?: Character & { isNew: boolean };
}
const NAMES = { shape: SHAPES, color: COLOR_NAMES, eyes: EYES, hat: HATS };

export function CollectionPage() {
  usePageTitle("Sparks");
  const [data, setData] = useState<Collection>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [custom, setCustom] = useState({ shape: 0, color: 1, eyes: 1, hat: 4 });
  useEffect(() => { api<Collection>("/collection").then(setData).catch(e => setError(e.message)); }, []);
  async function trade(path: string, body: object) {
    setBusy(true);
    setError("");
    try { setData(await api<Collection>("/collection/" + path, body)); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  }
  if (!data) return <main className="page-main"><div className="page-container quiz-stack"><h1 className="page-title">Sparks</h1>
    {error ? <p className="banner banner-error" role="alert">{error}</p> : <p className="muted" role="status">Loading your collection…</p>}</div></main>;

  const has = (item: string) => data.owned.some(o => o.item === item);
  const mine = data.owned.flatMap(o => {
    if (o.item.startsWith("custom:")) return [{ ...o, name: "Your own", look: o.item.slice(7), rarity: "rare" as const }];
    const spark = data.sparks.find(s => s.id === o.item);
    return spark ? [{ ...o, name: spark.name, look: spark.look, rarity: spark.rarity }] : [];
  });
  const titles = data.owned.filter(o => o.item.startsWith("title:")).map(o => o.item.slice(6));
  const banners = data.owned.filter(o => o.item.startsWith("banner:")).map(o => o.item.slice(7));
  const wear = (look: string) => <button type="button" className={"btn " + (data.look === look ? "btn-primary" : "btn-secondary")}
    aria-pressed={data.look === look} disabled={busy} onClick={() => void trade("equip", { look })}>{data.look === look ? "Wearing" : "Wear"}</button>;

  return <main className="page-main"><div className="page-container quiz-stack">
    <h1 className="page-title">Sparks</h1>
    <section className={"card profile banner-art-" + data.banner.toLowerCase()}>
      <Spark look={data.look} size={96} label="Your character" />
      <div><h2 className="card-title">{data.title || "Your character"}</h2>
        <p className="with-icon tokens"><Coins size={20} aria-hidden="true" />{plural(data.tokens, "token")}</p>
        <small>Earned by playing: {data.earnedToday} of {data.dailyCap} today.</small></div>
      <div className="profile-picks">
        <label className="field">Title<select className="select" value={data.title} disabled={busy || !titles.length} onChange={e => void trade("equip", { title: e.target.value })}>
          <option value="">None</option>{titles.map(t => <option key={t}>{t}</option>)}</select></label>
        <label className="field">Banner<select className="select" value={data.banner} disabled={busy || !banners.length} onChange={e => void trade("equip", { banner: e.target.value })}>
          <option value="">None</option>{banners.map(b => <option key={b}>{b}</option>)}</select></label>
      </div>
    </section>
    {error && <p className="banner banner-error" role="alert">{error}</p>}

    <section className="card quiz-stack">
      <h2 className="card-title">Packs</h2>
      {data.drawn && <div className={"drawn rarity-" + data.drawn.rarity} role="status">
        <Spark look={data.drawn.look} size={88} />
        <p><strong>{data.drawn.name}</strong> · {data.drawn.rarity}{data.drawn.isNew ? " · New!" : " · You have another copy"}</p>
      </div>}
      <div className="shop-grid">{data.packs.map(pack => <div key={pack.id} className="shop-item">
        <div className="pack-preview" aria-hidden="true">{data.sparks.filter(s => s.pack === pack.id).slice(0, 3).map(s => <Spark key={s.id} look={s.look} size={36} />)}</div>
        <strong>{pack.name}</strong>
        <button type="button" className="btn btn-primary" disabled={busy || data.tokens < pack.price} onClick={() => void trade("packs", { pack: pack.id })}>Open for {pack.price}</button>
      </div>)}</div>
    </section>

    <section className="card quiz-stack">
      <div><h2 className="card-title">This week’s shop</h2>
        <p className="page-subtitle">New items {new Date(data.shop.endsAt).toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" })}.</p></div>
      <div className="shop-grid">{data.shop.items.map(item => <div key={item.id} className="shop-item">
        {item.kind === "limited" ? <Spark look={item.look} size={56} />
          : <span className={item.kind === "banner" ? "swatch banner-art-" + item.name.toLowerCase() : "swatch title-swatch"} aria-hidden="true">{item.kind === "title" && "Aa"}</span>}
        <strong>{item.name}</strong><small>{item.kind === "limited" ? "This week only" : item.kind === "title" ? "Title" : "Banner"}</small>
        <button type="button" className="btn btn-secondary" disabled={busy || has(item.id) || data.tokens < item.price}
          onClick={() => void trade("buy", { item: item.id })}>{has(item.id) ? "Owned" : "Buy for " + item.price}</button>
      </div>)}</div>
    </section>

    <section className="card quiz-stack">
      <h2 className="card-title">Your characters</h2>
      <div className="shop-grid">
        {data.starters.map(look => <div key={look} className="shop-item"><Spark look={look} size={56} /><small>Free</small>{wear(look)}</div>)}
        {mine.map(c => <div key={c.item} className={"shop-item rarity-" + c.rarity}>
          <Spark look={c.look} size={56} /><strong>{c.name}{c.count > 1 && " ×" + c.count}</strong><small>{c.rarity}</small>
          {wear(c.look)}
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void trade("sell", { item: c.item })}>Sell for {data.sellPrice[c.rarity]}</button>
        </div>)}
      </div>
    </section>

    <section className="card quiz-stack">
      <h2 className="card-title">Make your own</h2>
      <div className="maker">
        <Spark look={[custom.shape, custom.color, custom.eyes, custom.hat].join("-")} size={120} label="Preview of your character" />
        <div className="setup-fields">{(Object.keys(NAMES) as (keyof typeof NAMES)[]).map(part => <label key={part} className="field">
          {{ shape: "Shape", color: "Colour", eyes: "Eyes", hat: "Hat" }[part]}
          <select className="select" value={custom[part]} onChange={e => setCustom({ ...custom, [part]: Number(e.target.value) })}>
            {NAMES[part].map((name, i) => <option key={name} value={i}>{name}</option>)}
          </select></label>)}</div>
      </div>
      <div><button type="button" className="btn btn-primary" disabled={busy || data.tokens < data.customPrice} onClick={() => void trade("custom", custom)}>Make it for {data.customPrice}</button></div>
    </section>
  </div></main>;
}
