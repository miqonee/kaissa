/* Объёмные фигурки DuoChess. Каждый файл содержит форму и три комплекта
   звёзд. Материалы освещены в той же студии, что и статичные рендеры. */
const DuoMesh = (() => {
  'use strict';
  const cache = new Map(),
    turn = 2 * Math.PI,
    rest = Math.PI / 18;
  let studioImage, atlas, renderer;
  const root = '/collection/v1/models/';
  async function unpack(id) {
    const response = await fetch(root + String(id).padStart(2, '0') + '.bin');
    if (!response.ok || !response.body) throw Error('Model unavailable');
    const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
    const buffer = await new Response(stream).arrayBuffer();
    const [count, num] = new Uint32Array(buffer, 0, 2);
    return {
      id,
      count,
      vertices: new Uint8Array(buffer, 8, count * 12),
      indices: new Uint16Array(buffer, 8 + count * 12, num * 3),
    };
  }
  function load(id) {
    if (!atlas) {
      studioImage = new Image();
      studioImage.src = root + 'studio.webp';
      atlas = studioImage.decode().catch((e) => {
        atlas = null;
        throw e;
      });
    }
    if (!cache.has(id)) {
      const model = unpack(id);
      cache.set(
        id,
        Promise.all([atlas, model])
          .then(([, m]) => m)
          .catch((e) => {
            cache.delete(id);
            throw e;
          }),
      );
    }
    return cache.get(id);
  }
  const vert = `#version 300 es
    precision highp float;
    layout(location=0) in vec3 position;
    layout(location=1) in vec3 normal;
    layout(location=2) in vec3 meta;
    uniform mat3 view;
    uniform float fit;
    uniform float grade;
    out vec3 N, P;
    flat out vec2 tile;
    out float ao;
    void main() {
      float id=meta.x;
      if(id==2.) id=grade-1.;
      if(id==5.) id=grade+2.;
      tile=vec2(mod(id,6.),floor(id/6.));
      ao=meta.y/255.;
      N=view*normal;
      P=view*position/7200.;
      gl_Position=vec4(fit*P.xy/2.308,-P.z/4.,1.);
      if(meta.z>0. && meta.z!=grade) gl_Position=vec4(3.,3.,3.,1.);
    }`;
  const frag = `#version 300 es
    precision highp float;
    uniform sampler2D studio;
    uniform vec3 light;
    uniform bool banner;
    in vec3 N, P;
    flat in vec2 tile;
    in float ao;
    out vec4 color;
    void main(){
      vec3 n=normalize(N);
      if(n.z<0.) n=-n;
      vec3 reflected=normalize(n+vec3(P.xy*.055,0.));
      vec2 uv=vec2(.5)+vec2(.49,-.49)*reflected.xy;
      vec3 steel=texture(studio,(tile+uv)/vec2(6.,4.)).rgb;
      // Diffuse red fabric. Limit the broad white reflection on the back of the flag.
      if(banner && tile == vec2(2.,3.)) {
        steel = min(steel,vec3(.84,.24,.21)) + .15*max(vec3(0.),steel-vec3(.84,.24,.21));
      }
      float shade=clamp(1.02+.047*P.y+.026*P.z, .83, 1.08);
      vec3 rgb=max(vec3(.0),steel*1.14-.097)*ao*shade;
      float band=P.x+.33*P.y+reflected.x*.57-light.y;
      float silk=exp(-band*band*9.);
      float rim=pow(1.-abs(n.z),3.);
      vec3 key=mix(vec3(.77,.89,1.),vec3(1.,.79,.44),light.z);
      rgb*=light.x;
      rgb+=key*(silk*(.085+.43*steel)+rim*(.08+(1.-light.x)*.9))*ao;
      color=vec4(rgb,1.);
    }`;
  function hardware(canvas, gl) {
    const program = gl.createProgram();
    for (const [type, src] of [
      [gl.VERTEX_SHADER, vert],
      [gl.FRAGMENT_SHADER, frag],
    ]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, src);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const loc = (name) => gl.getUniformLocation(program, name);
    const projectionScale = loc('fit'),
      banner = loc('banner');
    const view = loc('view'),
      material = loc('grade'),
      light = loc('light');
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, studioImage);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    for (const [i, type, normalized, offset] of [
      [0, gl.SHORT, false, 0],
      [1, gl.BYTE, true, 6],
      [2, gl.UNSIGNED_BYTE, false, 9],
    ]) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 3, type, normalized, 12, offset);
    }
    let previous;
    return (mesh, grade, size, m, intensity, band, warm, fit) => {
      if (gl.isContextLost()) throw new Error('Потерян контекст 3D');
      if (canvas.width !== size || canvas.height !== size) {
        canvas.width = canvas.height = size;
        gl.viewport(0, 0, size, size);
      }
      if (previous !== mesh) {
        gl.bufferData(gl.ARRAY_BUFFER, mesh.vertices, gl.STATIC_DRAW);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.indices, gl.STATIC_DRAW);
        previous = mesh;
      }
      gl.uniformMatrix3fv(view, false, m);
      gl.uniform1f(material, grade);
      gl.uniform1f(projectionScale, fit);
      gl.uniform1i(banner, mesh.id === 12 ? 1 : 0);
      gl.uniform3f(light, intensity, band, warm);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.drawElements(gl.TRIANGLES, mesh.indices.length, gl.UNSIGNED_SHORT, 0);
      return canvas;
    };
  }
  // Если аппаратная отрисовка не укладывается в бюджет кадра, используем
  // облегчённую проекцию во время движения. В покое возвращаем полное качество.
  let slowFrames = 0,
    lightweight;
  function reportFrame(gap) {
    if (!renderer || lightweight || gap <= 0 || gap > 175) return;
    slowFrames = gap > 43 ? slowFrames + 1 : Math.max(0, slowFrames - 1);
    if (slowFrames >= 4) lightweight = software();
  }
  // At a tilt the near edge of the base has a longer projected radius.
  // Keep the original resting angle and size. Fit the full rim for both renderers.
  function orbitScale(pitch) {
    const t = Math.max(0, Math.min(1, (Math.abs(pitch) - rest) / (Math.PI / 6 - rest)));
    return 1 - 0.073 * t * t * (3 - 2 * t);
  }
  function render(mesh, grade, size, yaw = 0, pitch = rest, intensity = 1, band = 6, warm = 0.5, moving = false) {
    const fit = orbitScale(pitch);
    const c = Math.cos(yaw),
      s = Math.sin(yaw),
      cp = Math.cos(pitch),
      sp = Math.sin(pitch);
    const m = [c, s * sp, -s * cp, -s, c * sp, -c * cp, 0, cp, sp];
    if (!renderer) {
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, preserveDrawingBuffer: true });
      if (gl)
        try {
          renderer = hardware(canvas, gl);
        } catch (e) {
          console.warn(e);
        }
      if (!renderer) renderer = lightweight = software();
    }
    if (moving && lightweight) return lightweight(mesh, grade, Math.min(size, 422), m, intensity, band, warm, fit);
    try {
      return renderer(mesh, grade, size, m, intensity, band, warm, fit);
    } catch (e) {
      console.warn(e);
      renderer = lightweight = software();
      return renderer(mesh, grade, size, m, intensity, band, warm, fit);
    }
  }

  // Без WebGL браузер сам проецирует те же треугольники и проверяет глубину.
  function software() {
    const canvas = document.createElement('canvas'),
      ctx = canvas.getContext('2d', { willReadFrequently: true });
    const w = (canvas.width = studioImage.width),
      h = (canvas.height = studioImage.height);
    ctx.drawImage(studioImage, 0, 0);
    const rgb = ctx.getImageData(0, 0, w, h).data;
    let frame, zBuffer;
    const points = new Float32Array(65536 * 6);
    return ({ id: objectId, vertices: v, indices: ids, count }, grade, size, m, intensity, band, warm, fit) => {
      const dim = Math.min(560, size),
        half = dim / 2;
      if (!frame || dim !== canvas.width) {
        canvas.width = canvas.height = dim;
        frame = ctx.createImageData(dim, dim);
        zBuffer = new Float32Array(dim * dim);
      }
      frame.data.fill(0);
      zBuffer.fill(-99);
      const pixel = frame.data,
        pos = new Int16Array(v.buffer, 8),
        norm = new Int8Array(v.buffer, 8);
      for (let i = 0, k = 0; i < count; i++, k += 6) {
        const x = pos[k] / 7200,
          y = pos[k + 1] / 7200,
          z = pos[k + 2] / 7200,
          j = k * 2;
        const X = x * m[0] + y * m[3],
          Y = x * m[1] + y * m[4] + z * m[7],
          Z = x * m[2] + y * m[5] + z * m[8];
        points[k] = half + (fit * X * half) / 2.308;
        points[k + 1] = half - (fit * Y * half) / 2.308;
        points[k + 2] = Z;
        const a = norm[j + 6] / 127,
          b = norm[j + 7] / 127,
          c = norm[j + 8] / 127;
        const nf = a * m[2] + b * m[5] + c * m[8],
          sg = nf >= 0 ? 1 : -1;
        const u = (a * m[0] + b * m[3]) * sg + 0.055 * X,
          q = (a * m[1] + b * m[4] + c * m[7]) * sg + 0.055 * Y;
        const r = 0.49 / Math.sqrt(u * u + q * q + nf * nf + 1e-8);
        const channel = v[j + 9],
          id = channel === 2 ? grade - 1 : channel === 5 ? grade + 2 : channel;
        const p =
          4 *
          ((((((id % 6) + 0.5 + u * r) * w) / 6) | 0) + w * ((((Math.floor(id / 6) + 0.5 - q * r) * h) / 4) | 0));
        const ao = v[j + 10] / 255,
          shade = ao * intensity * (1.02 + 0.047 * Y + 0.026 * Z);
        const d = X + 0.33 * Y + u * 0.57 - band,
          light = Math.exp(-9 * d * d),
          rim = (1 - Math.abs(nf)) ** 3;
        for (let l = 0; l < 3; l++) {
          let color = rgb[p + l];
          if (objectId === 12 && channel === 20) {
            const limit = 255 * (l === 0 ? 0.84 : l === 1 ? 0.24 : 0.21);
            if (color > limit) color = limit + 0.15 * (color - limit);
          }
          const key = l === 0 ? 0.77 + 0.23 * warm : l === 1 ? 0.89 - 0.1 * warm : 1 - 0.56 * warm;
          points[k + 3 + l] =
            Math.max(0, 1.14 * color - 24.7) * shade +
            key * ao * (light * (22 + 0.43 * color) + rim * (249 - 229 * intensity));
        }
      }
      for (let i = 0; i < ids.length; i += 3) {
        const flag = v[12 * ids[i] + 11];
        if (flag && flag !== grade) continue;
        const a = 6 * ids[i],
          b = 6 * ids[i + 1],
          c = 6 * ids[i + 2];
        const x = points[a],
          y = points[a + 1],
          x1 = points[b],
          y1 = points[b + 1],
          x2 = points[c],
          y2 = points[c + 1];
        const det = (x1 - x) * (y2 - y) - (x2 - x) * (y1 - y);
        if (Math.abs(det) < 0.00001) continue;
        const dx = (y2 - y) / det,
          dy = (x - x2) / det,
          ex = (y - y1) / det,
          ey = (x1 - x) / det;
        const l = Math.max(0, Math.ceil(Math.min(x, x1, x2))),
          r = Math.min(dim - 1, Math.floor(Math.max(x, x1, x2)));
        const t = Math.max(0, Math.ceil(Math.min(y, y1, y2))),
          bot = Math.min(dim - 1, Math.floor(Math.max(y, y1, y2)));
        for (let row = t; row <= bot; row++) {
          let u = (l - x) * dx + (row - y) * dy,
            vv = (l - x) * ex + (row - y) * ey,
            ptr = row * dim + l;
          for (let col = l; col <= r; col++, ptr++, u += dx, vv += ex) {
            const f = 1 - u - vv;
            if (u < 0 || vv < 0 || f < 0) continue;
            const z = points[a + 2] * f + points[b + 2] * u + points[c + 2] * vv;
            if (z < zBuffer[ptr]) continue;
            zBuffer[ptr] = z;
            for (let k = 0; k < 3; k++)
              pixel[ptr * 4 + k] = points[a + 3 + k] * f + points[b + 3 + k] * u + points[c + 3 + k] * vv;
            pixel[ptr * 4 + 3] = 255;
          }
        }
      }
      ctx.putImageData(frame, 0, 0);
      return canvas;
    };
  }
  function viewer(host, id, en = false) {
    const still = host.querySelector('img');
    const canvas = document.createElement('canvas');
    canvas.className = 'orbit';
    canvas.tabIndex = 0;
    canvas.setAttribute('role', 'slider');
    canvas.setAttribute('aria-valuemin', '0');
    canvas.setAttribute('aria-valuemax', '359');
    canvas.setAttribute(
      'aria-label',
      en
        ? 'Rotate the piece with arrow keys. Press Home to reset.'
        : 'Повернуть фигурку. Стрелки меняют ракурс, Home возвращает вид спереди.',
    );
    const rotate = document.createElement('button');
    rotate.className = 'turntable';
    rotate.title = en ? 'Turn 360°. Drag to rotate.' : 'Повернуть на 360°. Можно вращать мышью или пальцем';
    rotate.setAttribute('aria-label', en ? 'Rotate piece 360 degrees' : 'Повернуть фигурку на 360 градусов');
    rotate.innerHTML =
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7.5 8C4 8.7 2 10.1 2 12c0 2.7 4.5 5 10 5s10-2.3 10-5-4-4.8-9-5M16 4l-3.5 3 3.5 3"/></svg>360°';
    const ctx = canvas.getContext('2d');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    let grade = 1,
      yaw = 0,
      pitch = rest,
      frame,
      mesh,
      drag;
    function alive() {
      return host.isConnected && host.closest('dialog')?.open;
    }
    function draw(moving = false) {
      if (!alive() || !mesh) return;
      const size = Math.round(
        Math.min(800, Math.max(360, still.offsetWidth * Math.min(devicePixelRatio * 1.35, 2.4))),
      );
      if (canvas.width !== size || canvas.height !== size) canvas.height = canvas.width = size;
      ctx.clearRect(0, 0, size, size);
      ctx.drawImage(render(mesh, grade, size, yaw, pitch, 1, 6, 0.5, moving), 0, 0, size, size);
      const angle = Math.round((((yaw % turn) + turn) * 360) / turn) % 360;
      canvas.setAttribute('aria-valuenow', angle);
      canvas.setAttribute('aria-valuetext', angle + '°');
    }
    function glide(arc, duration, auto = false, resetPitch = false) {
      cancelAnimationFrame(frame);
      const start = performance.now(),
        from = yaw,
        tilt = pitch;
      let previous;
      function tick(now) {
        if (!alive()) return;
        if (previous) reportFrame(now - previous);
        previous = now;
        const t = Math.max(0, Math.min(1, (now - start) / duration));
        const f = auto ? t * t * (3 - 2 * t) : 1 - (1 - t) ** 3;
        yaw = from + arc * f;
        if (resetPitch) pitch = tilt + (rest - tilt) * f;
        draw(t < 1);
        if (t < 1) frame = requestAnimationFrame(tick);
      }
      frame = requestAnimationFrame(tick);
    }
    canvas.onpointerdown = (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      cancelAnimationFrame(frame);
      canvas.setPointerCapture(e.pointerId);
      drag = { x: e.clientX, y: e.clientY, t: e.timeStamp, v: 0, id: e.pointerId };
    };
    canvas.onpointermove = (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      const dx = ((e.clientX - drag.x) * turn) / canvas.offsetWidth;
      yaw += dx;
      pitch = Math.max(-0.31, Math.min(0.83, pitch + ((e.clientY - drag.y) * 2) / canvas.offsetWidth));
      drag.v = 0.52 * drag.v + (0.48 * dx) / Math.max(8, e.timeStamp - drag.t);
      drag.x = e.clientX;
      drag.y = e.clientY;
      drag.t = e.timeStamp;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => draw(true));
    };
    canvas.onpointerup = (e) => {
      if (!drag || drag.id !== e.pointerId) return;
      if (!reduced.matches && e.timeStamp - drag.t < 85 && Math.abs(drag.v) > 0.0001)
        glide(Math.max(-1.3, Math.min(1.3, drag.v * 106)), 340);
      else {
        cancelAnimationFrame(frame);
        draw();
      }
      drag = null;
    };
    canvas.onlostpointercapture = () => {
      drag = null;
    };
    canvas.onkeydown = (e) => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
      e.preventDefault();
      cancelAnimationFrame(frame);
      if (e.key === 'Home' || e.key === 'End') {
        yaw = e.key === 'Home' ? 0 : (turn * 359) / 360;
        pitch = rest;
      } else yaw += ((e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : -1) * turn) / 24;
      draw();
    };
    rotate.onclick = () => {
      if (reduced.matches) {
        yaw += turn / 4;
        pitch = rest;
        draw();
      } else glide(turn, 2050, true, true);
    };
    if (reduced.matches) {
      rotate.title = en ? 'Turn 90°' : 'Повернуть на 90°';
      rotate.setAttribute('aria-label', rotate.title);
    }
    load(id)
      .then((m) => {
        if (!alive()) return;
        mesh = m;
        host.append(canvas, rotate);
        // Начинаем со стороны морды, чтобы дальнее крыло не дробило силуэт.
        if (!reduced.matches) yaw = id === 9 ? 0.36 : -0.58;
        draw();
        host.classList.add('interactive');
        if (yaw) glide(-yaw, 980);
      })
      .catch((e) => {
        canvas.remove();
        rotate.remove();
        console.warn(e);
      });
    return (n) => {
      grade = n;
      draw();
    };
  }
  return { viewer, load, render, reportFrame };
})();

export default DuoMesh;
