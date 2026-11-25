import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';

/** One screen-sized pass, after tone mapping. No extra scene render or supersampling. */
export function rasterAntialias(width: number, height: number) {
  const output = new OutputPass();
  // Render targets contain premultiplied alpha. Tone-map the actual colour,
  // then premultiply display RGB so FXAA interpolates transparent edges without
  // a dark fringe. Opaque exports (alpha = 1) retain the same colour pipeline.
  output.material.fragmentShader = output.material.fragmentShader
    .replace('gl_FragColor = texture2D( tDiffuse, vUv );', `
      gl_FragColor = texture2D( tDiffuse, vUv );
      if (gl_FragColor.a > 0.0) gl_FragColor.rgb /= gl_FragColor.a;
    `)
    .replace(/}\s*$/, 'gl_FragColor.rgb *= gl_FragColor.a; }');
  const smoothing = new ShaderPass({
    ...FXAAShader,
    name: 'Real3DExportFXAA',
    fragmentShader: FXAAShader.fragmentShader
      // Include coverage: even a black object on a transparent background needs
      // its silhouette smoothed. On opaque surfaces this is a constant offset.
      .replace('return dot( Sample( tex2D, uv ).rgb, vec3( 0.3, 0.59, 0.11 ) );', `
        vec4 sampleColor = Sample( tex2D, uv );
        return dot(sampleColor.rgb, vec3(0.3, 0.59, 0.11)) + 0.25 * sampleColor.a;
      `)
      .replace('gl_FragColor = ApplyFXAA( tDiffuse, resolution.xy, vUv );', `
        gl_FragColor = ApplyFXAA( tDiffuse, resolution.xy, vUv );
        // ImageData/PNG expect straight alpha, not premultiplied RGB.
        if (gl_FragColor.a > 0.0) gl_FragColor.rgb /= gl_FragColor.a;
        else gl_FragColor.rgb = vec3(0.0);
      `),
  });
  smoothing.uniforms.resolution.value.set(1 / width, 1 / height);
  for (const pass of [output, smoothing]) {
    pass.material.depthTest = false;
    pass.material.depthWrite = false;
    pass.material.toneMapped = false;
  }
  return { output, smoothing };
}
