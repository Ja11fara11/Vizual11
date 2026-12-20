#pragma once

namespace Shaders
{
inline constexpr const char* vertex = R"(
#version 330 core
layout (location = 0) in vec2 position;
out vec2 v_uv;
void main() {
    v_uv = position * 0.5 + 0.5;
    gl_Position = vec4(position, 0.0, 1.0);
}
)";

inline constexpr const char* fragmentLogoReactive = R"(
#version 330 core
in vec2 v_uv;
out vec4 fragColor;

uniform sampler2D u_logoTex;
uniform vec2 u_resolution;
uniform float u_time;
uniform float u_sub;
uniform float u_bass;
uniform float u_mid;
uniform float u_high;
uniform float u_transient;
uniform int u_mode;
uniform float u_distortion;
uniform float u_chromatic;
uniform float u_scale;

vec4 sampleLogo(vec2 uv) {
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return vec4(0.0);
    return texture(u_logoTex, uv);
}

void main() {
    float aspect = u_resolution.x / max(1.0, u_resolution.y);
    vec2 centered = (v_uv - 0.5) * vec2(aspect, 1.0);
    float pulse = 1.0 + (u_sub * 0.09 + u_transient * 0.14);
    float logoScale = max(0.25, u_scale);
    vec2 uv = centered / (0.68 * logoScale * pulse) + 0.5;

    float split = u_chromatic * (u_transient * 0.024 + u_high * 0.01);
    vec3 col = vec3(0.035, 0.035, 0.043);

    if (u_mode == 0) {
        float grid = 64.0;
        vec2 cell = (floor(uv * grid) + 0.5) / grid;
        vec2 local = fract(uv * grid) - 0.5;
        float mask = sampleLogo(cell).a;
        float wave = sin(cell.y * 28.0 + u_time * 3.0) * u_bass * 0.08 * u_distortion;
        float r = mask * (0.34 + u_sub * 0.22 + wave);
        float dot = smoothstep(r + 0.04, r - 0.04, length(local));
        vec3 dotCol = mix(vec3(0.95, 0.95, 0.96), vec3(0.90, 0.61, 0.18), u_transient);
        col = mix(col, dotCol, dot);
    } else if (u_mode == 1) {
        float ripple = sin(uv.y * 32.0 + u_time * 4.2) * u_bass * 0.045 * u_distortion;
        vec2 wuv = vec2(uv.x + ripple, uv.y);
        float aR = sampleLogo(wuv - vec2(split, 0.0)).a;
        float aG = sampleLogo(wuv).a;
        float aB = sampleLogo(wuv + vec2(split, 0.0)).a;
        col += vec3(aR * 0.92, aG * 0.92, aB * 0.98);
    } else {
        float tear = step(0.86 - u_transient * 0.35, fract(sin(floor(uv.y * 42.0) * 12.98 + floor(u_time * 12.0)) * 43758.5));
        float shift = tear * (u_transient * 0.06) * u_distortion;
        vec2 suv = vec2(uv.x + shift, uv.y);
        float aR = sampleLogo(suv - vec2(split, 0.0)).a;
        float aG = sampleLogo(suv).a;
        float aB = sampleLogo(suv + vec2(split, 0.0)).a;
        float scan = 0.88 + 0.12 * sin(v_uv.y * u_resolution.y * 1.4);
        col += vec3(aR * 0.98, aG * 0.88, aB * 0.64) * scan;
    }

    float vig = smoothstep(0.95, 0.25, length(centered));
    fragColor = vec4(col * (0.65 + 0.35 * vig), 1.0);
}
)";
}
