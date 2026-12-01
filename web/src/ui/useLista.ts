import { useMemo, useState } from "react";

/** Buscar, filtrar y ordenar una lista en el navegador (sin pedir nada nuevo al servidor). */
export function useLista<T, F extends string, O extends string>(items: T[] | null, cfg: {
  texto: (t: T) => string;
  filtros: Record<F, (t: T) => boolean>;
  ordenes: Record<O, (a: T, b: T) => number>;
  filtro: F;
  orden: O;
}) {
  const [busqueda, setBusqueda] = useState("");
  const [filtro, setFiltro] = useState<F>(cfg.filtro);
  const [orden, setOrden] = useState<O>(cfg.orden);

  const q = busqueda.trim().toLocaleLowerCase("es");
  const coinciden = useMemo(
    () => (items ?? []).filter((t) => !q || normalizar(cfg.texto(t)).includes(normalizar(q))),
    [items, q],
  );
  const conteos = useMemo(() => {
    const c = {} as Record<F, number>;
    for (const k of Object.keys(cfg.filtros) as F[]) c[k] = coinciden.filter(cfg.filtros[k]).length;
    return c;
  }, [coinciden]);
  const visibles = useMemo(
    () => coinciden.filter(cfg.filtros[filtro]).sort(cfg.ordenes[orden]),
    [coinciden, filtro, orden],
  );
  const limpiar = () => { setBusqueda(""); setFiltro(cfg.filtro); };
  return { visibles, conteos, busqueda, setBusqueda, filtro, setFiltro, orden, setOrden, limpiar, hayFiltros: !!q || filtro !== cfg.filtro };
}

/** Sin mayúsculas ni tildes, para que «andres» encuentre «Andrés». */
export const normalizar = (s: string) => s.toLocaleLowerCase("es").normalize("NFD").replace(/\p{M}/gu, "");
