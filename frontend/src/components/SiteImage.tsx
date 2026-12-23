"use client";

import Image, { type ImageProps } from "next/image";
import { siteImageProps } from "@/lib/images/cloudinary-loader";

/**
 * next/image con la entrega adecuada a cada origen (ver lib/images/cloudinary-loader.ts): Cloudinary con su loader,
 * otros dominios sin optimizar, locales con el optimizador. Mismas props, mismo marcado y mismo layout que <Image>.
 * Es un componente de cliente porque el loader es una función (no puede pasar de un componente de servidor a uno de
 * cliente como prop).
 */
export default function SiteImage(props: ImageProps) {
  return <Image {...props} {...siteImageProps(props.src)} />;
}
