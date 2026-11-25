import { Color, DataTexture, EquirectangularReflectionMapping, FloatType, LinearFilter, RGBAFormat, Vector3 } from 'three';

/** Artistic sun positions, not a geolocated solar study. */
export function daylightDirection(lightingId: string | null | undefined): Vector3 {
  const angle = lightingId === 'light-summer' ? 68 : lightingId === 'light-overcast' ? 24 : lightingId === 'light-golden-hour' ? 14 : lightingId === 'light-warm-sunset' ? 7 : lightingId === 'light-evening' ? 8 : lightingId === 'light-night-soft' ? 28 : 48;
  const elevation = angle * Math.PI / 180, azimuth = -35 * Math.PI / 180;
  return new Vector3(Math.sin(azimuth) * Math.cos(elevation), Math.sin(elevation), Math.cos(azimuth) * Math.cos(elevation));
}

/** A local HDR sky for background and image-based lighting; no network or image synthesis. */
export function daylightTexture(lightingId: string | null | undefined, width = 512): DataTexture {
  const height = width / 2, pixels = new Float32Array(width * height * 4);
  const warm = ['light-golden-hour', 'light-warm-sunset', 'light-evening'].includes(lightingId ?? '');
  const overcast = lightingId === 'light-overcast';
  const zenith = new Color(overcast ? '#aab9c8' : warm ? '#7095be' : '#729fc9');
  const horizon = new Color(overcast ? '#d6dce1' : warm ? '#eed4ad' : '#e2e7e9');
  const ground = new Color('#aaa795');
  const sun = daylightDirection(lightingId), ray = new Vector3(), color = new Color();
  for (let y = 0; y < height; y++) {
    const latitude = (y / (height - 1) - .5) * Math.PI, up = Math.sin(latitude), ring = Math.cos(latitude);
    for (let x = 0; x < width; x++) {
      const longitude = (x / width - .5) * Math.PI * 2;
      ray.set(Math.cos(longitude) * ring, up, Math.sin(longitude) * ring);
      color.copy(horizon).lerp(up >= 0 ? zenith : ground, Math.pow(Math.abs(up), .4));
      // Broad radiance around the sun, with a bounded HDR peak. The directional light casts shadows.
      const glow = Math.pow(Math.max(0, ray.dot(sun)), 32) * (overcast ? 0 : warm ? 1.1 : .7);
      const offset = (y * width + x) * 4;
      pixels[offset] = color.r + glow;
      pixels[offset + 1] = color.g + glow * (warm ? .65 : .9);
      pixels[offset + 2] = color.b + glow * (warm ? .32 : 1);
      pixels[offset + 3] = 1;
    }
  }
  const texture = new DataTexture(pixels, width, height, RGBAFormat, FloatType);
  texture.mapping = EquirectangularReflectionMapping;
  texture.magFilter = LinearFilter; texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
