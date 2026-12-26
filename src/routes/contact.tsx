import { createFileRoute, Link } from "@tanstack/react-router";

import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { REPO_URL } from "@/lib/agent-readiness";

const ContactPage = () => (
  <main className="stagger-in flex flex-1 flex-col gap-5">
    <Card>
      <CardHeader>
        <h1 className="font-display text-xl leading-snug font-medium">
          Contacto e incidencias
        </h1>
      </CardHeader>
      <CardContent>
        <div className="flex flex-col gap-4 text-sm leading-relaxed text-muted-foreground">
          <p>
            El servicio de registro de visitas y códigos de puerta está
            gestionado por el Ayuntamiento de Aldearrodrigo (Salamanca, España).
          </p>
          <section className="flex flex-col gap-1.5">
            <h2 className="font-display text-base font-medium text-fg">
              Incidencias de acceso a una puerta
            </h2>
            <p>
              Si el código de cuatro cifras se ha rotado recientemente y la
              puerta no abre, espera unos segundos y recarga la página principal
              para registrar de nuevo la visita. Si el problema persiste o la
              puerta aparece como no disponible, acude o avisa directamente en
              el Ayuntamiento de Aldearrodrigo.
            </p>
          </section>
          <section className="flex flex-col gap-1.5">
            <h2 className="font-display text-base font-medium text-fg">
              Derechos de privacidad y soporte técnico
            </h2>
            <p>
              Para consultas relacionadas con la protección de datos o para
              ejercer tus derechos conforme al RGPD sobre el registro de
              visitas, dirígete al Ayuntamiento de Aldearrodrigo como
              responsable del tratamiento.
            </p>
            <p>
              Las incidencias técnicas del software abierto se documentan en el{" "}
              <a
                className="text-fg underline underline-offset-2"
                href={REPO_URL}
                rel="noreferrer"
                target="_blank"
              >
                repositorio público en GitHub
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

export const Route = createFileRoute("/contact")({
  head: () => ({
    meta: [{ title: "Contacto — Acceso" }],
  }),
  component: ContactPage,
});
