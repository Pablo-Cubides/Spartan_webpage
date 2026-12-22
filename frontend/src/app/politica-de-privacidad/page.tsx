import type { Metadata } from "next";
import { pageOpenGraph } from "@/lib/seo/metadata";

const BASE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://www.triarvon.com";

export const metadata: Metadata = {
  // Sin «| Triarvon»: lo añade la plantilla del layout raíz (F4/T3).
  title: "Política de Privacidad",
  description:
    "Política de privacidad integral de Triarvon. Conoce cómo gestionamos, protegemos y resguardamos tus datos personales y tus derechos de privacidad.",
  alternates: {
    canonical: `${BASE_URL}/politica-de-privacidad`,
  },
  openGraph: pageOpenGraph({
    path: "/politica-de-privacidad",
    title: "Política de Privacidad | Triarvon",
    description:
      "Política de privacidad integral de Triarvon. Conoce cómo gestionamos, protegemos y resguardamos tus datos personales y tus derechos de privacidad.",
  }),
};

export default function PrivacidadPage() {
  return (
    <div className="px-6 py-12 mx-auto max-w-4xl text-white">
      <h1 className="text-3xl md:text-4xl font-bold mb-4 text-[#C62828]">
        Política de Privacidad — Triarvon
      </h1>
      <p className="text-base text-gray-200 leading-relaxed mb-6">
        Esta política explica qué datos recogemos cuando usas Triarvon, para qué
        los usamos, con qué proveedores los compartimos y cuánto tiempo los
        guardamos. Si algo no está claro, escríbenos al correo que aparece
        abajo.
      </p>

      <div className="space-y-6 text-gray-300 leading-relaxed">
        <p className="text-sm text-gray-400">
          Última actualización: Diciembre de 2026 • Versión 2.2
        </p>
        <p>
          <strong className="text-white">Responsable del Tratamiento:</strong>{" "}
          Andrés Guerrero / Triarvon •{" "}
          <strong className="text-white">Correo Oficial de Privacidad:</strong>{" "}
          triarvonmarket@gmail.com
        </p>

        <div className="bg-[#181a1d] p-6 rounded-lg border border-gray-800">
          <h2 className="text-2xl font-bold text-white mb-4">
            Resumen de Compromisos Clave de Privacidad
          </h2>
          <ul className="list-disc list-inside space-y-2 text-gray-200 text-sm">
            <li>
              <strong className="text-white">Datos de Registro:</strong> Correo
              electrónico, alias y nombre público para la administración de tu
              cuenta y la asignación de créditos.
            </li>
            <li>
              <strong className="text-white">Uso de Herramientas de IA:</strong>{" "}
              Las fotos que subes a los asesores y los mensajes que escribes al
              coach se envían a Google Gemini para generar las respuestas. Las
              fotos se guardan en Cloudinary y los mensajes del coach, cifrados,
              en nuestra base de datos.
            </li>
            <li>
              <strong className="text-white">Pagos y Transacciones:</strong> No
              almacenamos números de tarjetas de crédito ni credenciales
              bancarias en nuestros servidores; todos los cobros se gestionan
              mediante una pasarela cifrada certificada (MercadoPago).
            </li>
            <li>
              <strong className="text-white">Derechos del Usuario:</strong>{" "}
              Puedes pedirnos por correo una copia de tus datos, corregirlos o
              borrar tu cuenta y sus registros.
            </li>
          </ul>
        </div>

        <h2 className="text-2xl font-bold text-white pt-4">
          1. Información que recopilamos y procesamos
        </h2>
        <p>
          Recopilamos únicamente la información indispensable para brindarte una
          experiencia funcional y personalizada:
        </p>
        <ul className="list-disc list-inside space-y-1 text-sm pl-4">
          <li>
            <strong>Datos proporcionados directamente:</strong> Correo
            electrónico, nombre y alias. Tu contraseña no la guardamos nosotros:
            el inicio de sesión lo gestiona Firebase Authentication (Google). Si
            usas el coach, también tus objetivos y preferencias.
          </li>
          <li>
            <strong>Imágenes y archivos de consulta:</strong> Las fotos que
            subes al Asesor de Forma de Cara o al Asesor de Estilo. Se usan solo
            para generar tus recomendaciones.
          </li>
          <li>
            <strong>Registros de interacción técnica:</strong> Datos técnicos de
            tu visita (navegador, sistema operativo, páginas visitadas) que
            recogen nuestro alojamiento (Vercel) y las herramientas de analítica
            (Google Analytics y Vercel Analytics).
          </li>
          <li>
            <strong>Compras:</strong> importe, créditos recibidos, método de
            pago, identificador del pago y su estado. Los datos de tu tarjeta
            los gestiona la pasarela de pago (MercadoPago); nosotros no
            los recibimos.
          </li>
        </ul>

        <h2 className="text-2xl font-bold text-white pt-4">
          2. Finalidad y base jurídica del tratamiento
        </h2>
        <p>
          El tratamiento de tus datos responde a las siguientes finalidades
          legítimas:
        </p>
        <ul className="list-disc list-inside space-y-1 text-sm pl-4">
          <li>
            <strong>Ejecución del servicio:</strong> Permitir el inicio de
            sesión, el balance de créditos y la entrega de respuestas en los
            chats de mentoría y herramientas de visión artificial.
          </li>
          <li>
            <strong>Comunicaciones operativas:</strong> Envío de confirmaciones
            de compra, restablecimiento de accesos y avisos relevantes de
            seguridad del sistema.
          </li>
          <li>
            <strong>Consentimiento para boletines:</strong> Si te suscribes
            expresamente a nuestro boletín informativo, recibirás artículos
            editoriales y novedades, pudiendo revocar tu consentimiento con un
            solo clic en cualquier momento.
          </li>
        </ul>

        <h2 className="text-2xl font-bold text-white pt-4">
          3. Seguridad, almacenamiento y retención de datos
        </h2>
        <p>
          La web se sirve siempre por HTTPS. Los mensajes del coach se guardan
          cifrados (AES-256-GCM); el resto de los datos de tu cuenta, no.
        </p>
        <p>Cuánto tiempo guardamos cada cosa:</p>
        <ul className="list-disc list-inside space-y-1 text-sm pl-4">
          <li>
            <strong>Cuenta, créditos y compras:</strong> mientras tu cuenta
            exista.
          </li>
          <li>
            <strong>Mensajes y perfil del coach:</strong> mientras tu cuenta
            exista.
          </li>
          <li>
            <strong>Fotos de los asesores:</strong> se borran solas en 24
            horas (la limpieza se hace una vez al día, así que pueden durar
            hasta 48 horas). Con la sesión iniciada puedes borrarlas antes con
            «Borrar mis fotos ahora», en cada asesor.
          </li>
          <li>
            <strong>Datos enviados a Google Gemini:</strong> según las
            condiciones de Google. Google puede usarlos para mejorar sus
            productos, y pueden revisarlos personas de Google.
          </li>
          <li>
            <strong>Analítica:</strong> según el plazo configurado en Google
            Analytics.
          </li>
        </ul>
        <p>
          Si pides borrar tu cuenta, lo hacemos en un máximo de 15 días hábiles,
          el plazo que fija la Ley 1581 de 2012 para los reclamos.
        </p>

        <h2 className="text-2xl font-bold text-white pt-4">
          4. Proveedores con los que compartimos datos
        </h2>
        <p>
          Para que el servicio funcione, estos proveedores reciben o guardan
          parte de tus datos:
        </p>
        <ul className="list-disc list-inside space-y-1 text-sm pl-4">
          <li>
            <strong>Vercel:</strong> alojamiento de la web y analítica de
            visitas (Vercel Analytics).
          </li>
          <li>
            <strong>Base de datos (PostgreSQL):</strong> cuenta, créditos,
            compras y datos del coach.
          </li>
          <li>
            <strong>Google (Firebase Authentication):</strong> inicio de sesión.
          </li>
          <li>
            <strong>Google (Gemini):</strong> genera las respuestas del coach y
            analiza las fotos de los asesores.
          </li>
          <li>
            <strong>Cloudinary:</strong> guarda las fotos de los asesores y las
            imágenes generadas.
          </li>
          <li>
            <strong>Google Analytics:</strong> estadísticas de uso de la web,
            solo si aceptas las cookies analíticas.
          </li>
          <li>
            <strong>MercadoPago:</strong> cobra las
            compras de créditos.
          </li>
          <li>
            <strong>Brevo:</strong> envía los correos de compra y la newsletter.
          </li>
        </ul>

        <h2 className="text-2xl font-bold text-white pt-4">
          5. Política de cookies y tecnologías similares
        </h2>
        <p>
          Usamos cookies esenciales para mantener tu sesión iniciada. Las
          cookies analíticas (Google Analytics) solo se activan si las aceptas
          en el aviso de cookies. Puedes rechazarlas o cambiar tu elección en
          cualquier momento en «Preferencias de cookies», en el pie de página.
        </p>

        <h2 className="text-2xl font-bold text-white pt-4">6. Tus derechos</h2>
        <p>
          Tienes pleno derecho a ejercer en cualquier momento tus facultades de:
        </p>
        <ul className="list-disc list-inside space-y-1 text-sm pl-4">
          <li>
            <strong>Acceso:</strong> Solicitar copia de los datos personales
            almacenados en tu cuenta.
          </li>
          <li>
            <strong>Rectificación:</strong> Corregir información incompleta,
            inexacta o desactualizada.
          </li>
          <li>
            <strong>Cancelación / Supresión:</strong> Exigir el borrado
            definitivo de tu perfil y registros vinculados.
          </li>
          <li>
            <strong>Oposición y Limitación:</strong> Oponerte al tratamiento de
            datos con fines promocionales o limitar su alcance.
          </li>
        </ul>
        <p>
          Para ejercerlos, escríbenos al correo de privacidad. Respondemos las
          consultas en un máximo de 10 días hábiles y las solicitudes de
          corrección o borrado en un máximo de 15 días hábiles (Ley 1581 de
          2012, artículos 14 y 15).
        </p>

        <h2 className="text-2xl font-bold text-white pt-4">
          7. Protección de menores de edad
        </h2>
        <p>
          Nuestros servicios y herramientas están dirigidos exclusivamente a
          personas mayores de 18 años. No recopilamos deliberadamente
          información perteneciente a menores de edad. En caso de detectar
          registros de menores sin consentimiento parental demostrable,
          procederemos de inmediato a su cancelación y eliminación permanente de
          nuestros sistemas.
        </p>

        <h2 className="text-2xl font-bold text-white pt-4">
          8. Canales de contacto y resolución de inquietudes
        </h2>
        <p>
          Para cualquier consulta, aclaración o solicitud relacionada con esta
          Política de Privacidad o el tratamiento de tus datos personales,
          puedes escribirnos directamente a:{" "}
          <strong className="text-white">triarvonmarket@gmail.com</strong>.
          Respondemos en los plazos indicados en la sección 6.
        </p>

        <h2 className="text-2xl font-bold text-white pt-4">
          9. Normas de referencia
        </h2>
        <p className="text-sm">
          Puedes consultar la normativa de protección de datos en estas fuentes:
        </p>
        <ul className="list-disc list-inside space-y-2 text-sm pl-4 text-gray-300">
          <li>
            <strong className="text-white">
              Reglamento General de Protección de Datos (RGPD / GDPR):
            </strong>{" "}
            Consulta el marco normativo comunitario en el{" "}
            <a
              href="https://eur-lex.europa.eu/eli/reg/2016/679/oj"
              target="_blank"
              rel="noopener noreferrer"
              className="text-red-400 hover:text-red-300 underline"
            >
              Diario Oficial de la Unión Europea (EUR-Lex)
            </a>{" "}
            y su análisis en la{" "}
            <a
              href="https://es.wikipedia.org/wiki/Reglamento_General_de_Protecci%C3%B3n_de_Datos"
              target="_blank"
              rel="noopener noreferrer"
              className="text-red-400 hover:text-red-300 underline"
            >
              Enciclopedia Wikipedia: RGPD
            </a>
            .
          </li>
          <li>
            <strong className="text-white">
              Régimen de Protección de Datos Personales (Habeas Data):
            </strong>{" "}
            Directrices de la Superintendencia de Industria y Comercio en{" "}
            <a
              href="https://www.sic.gov.co/sobre-la-proteccion-de-datos-personales"
              target="_blank"
              rel="noopener noreferrer"
              className="text-red-400 hover:text-red-300 underline"
            >
              Portal Oficial SIC (.gov.co)
            </a>
            .
          </li>
          <li>
            <strong className="text-white">Ley 1581 de 2012:</strong>{" "}
            <a
              href="http://www.secretariasenado.gov.co/senado/basedoc/ley_1581_2012.html"
              target="_blank"
              rel="noopener noreferrer"
              className="text-red-400 hover:text-red-300 underline"
            >
              Ley 1581 de 2012 (Secretaría del Senado)
            </a>
            .
          </li>
        </ul>
      </div>
    </div>
  );
}
