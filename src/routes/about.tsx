import { createFileRoute, Link } from "@tanstack/react-router";

import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { VISIT_RETENTION_DAYS } from "@/lib/access.rules";
import { REPO_URL } from "@/lib/agent-readiness";

const AboutPage = () => (
  <main className="stagger-in flex flex-1 flex-col gap-5">
    <Card>
      <CardHeader>
        <h1 className="font-display text-xl leading-snug font-medium">
          Acerca del sistema de acceso
        </h1>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-4 text-sm leading-relaxed text-muted-foreground">
          <p>
            Acceso es una aplicación municipal de código abierto diseñada para
            facilitar la entrada a puertas e instalaciones locales gestionadas
            por el Ayuntamiento de Aldearrodrigo (Salamanca, España).
          </p>
          <section className="flex flex-col gap-1.5">
            <h2 className="font-display text-base font-medium text-fg">
              Cómo funciona para visitantes
            </h2>
            <p>
              Cada puerta municipal dispone de su propia ubicación y de un
              código numérico de cuatro cifras. Desde la página principal, o
              escaneando la pegatina QR colocada junto a la entrada, cualquier
              persona puede seleccionar la puerta, indicar su nombre y apellidos
              y registrar la visita para ver el código vigente al instante.
            </p>
          </section>
          <section className="flex flex-col gap-1.5">
            <h2 className="font-display text-base font-medium text-fg">
              Gestión municipal y transparencia
            </h2>
            <p>
              El personal autorizado del ayuntamiento accede al panel de gestión
              con una contraseña compartida para añadir ubicaciones, rotar
              códigos cuando sea necesario, descargar pegatinas QR y revisar las
              visitas registradas. Las filas con nombres personales se eliminan
              automáticamente pasados {VISIT_RETENTION_DAYS} días y únicamente
              se conserva el contador agregado por puerta.
            </p>
            <p>
              El código fuente está publicado bajo licencia MIT en{" "}
              <a
                className="text-fg underline underline-offset-2"
                href={REPO_URL}
                rel="noreferrer"
                target="_blank"
              >
                GitHub
              </a>
              .
            </p>
          </section>
        </div>
      </CardContent>
    </Card>
    <p className="text-center text-xs text-muted-foreground">
      <Link className="underline-offset-2 hover:underline" to="/">
        Volver al código
      </Link>
    </p>
  </main>
);

export const Route = createFileRoute("/about")({
  head: () => ({
    meta: [{ title: "Acerca de — Acceso" }],
  }),
  component: AboutPage,
});
