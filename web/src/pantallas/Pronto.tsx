import { infoPantalla, useApp, type ClavePantalla } from "../estructura/base";
import { Boton, Encabezado, Vacio } from "../ui/componentes";

const TEXTOS: Partial<Record<ClavePantalla, { descripcion: string; que: string; boton: string }>> = {
  canales: {
    descripcion: "Perfil de cada canal y su conexión con YouTube.",
    que: "Aquí verás tus canales, su perfil (tono, voz, estilo, reglas legales) y el asistente «Nuevo canal». Llega en la fase 2, cuando exista su parte del servidor.",
    boton: "Nuevo canal",
  },
  nichos: {
    descripcion: "Banco de nichos para abrir canales nuevos.",
    que: "Aquí podrás proponer nichos, pedir a Andrés que los evalúe y abrirlos como canal. Llega en la fase 2.",
    boton: "Proponer nicho",
  },
  informes: {
    descripcion: "Informe del analista con filtros por canal y periodo.",
    que: "Aquí estará el informe del analista con vista previa y descarga en PDF. Llega en una fase posterior.",
    boton: "Descargar PDF",
  },
};

/** Pantallas que aún no tienen servidor: se ven, pero no simulan datos ni acciones. */
export function Pronto({ clave }: { clave: ClavePantalla }) {
  const { ir } = useApp();
  const info = infoPantalla(clave);
  const t = TEXTOS[clave];
  return (
    <div className="pantalla">
      <Encabezado titulo={info.nombre} descripcion={t?.descripcion}>
        {t && <Boton variante="primario" icono="mas" disabled title="Pronto">{t.boton} · Pronto</Boton>}
      </Encabezado>
      <Vacio icono={info.icono} titulo="Pronto" texto={t?.que ?? "Esta pantalla llega en una fase posterior."}>
        <Boton onClick={() => ir("inicio")}>Volver a Inicio</Boton>
      </Vacio>
    </div>
  );
}
