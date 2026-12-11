import { defineComponent, h } from "vue";
import { hugeiconsLicense } from "./icon-license.js";

type IconSvgObject = ReadonlyArray<
  readonly [string, Readonly<Record<string, string | number>>]
>;

export function createRoundedIcon(name: string, icon: IconSvgObject) {
  const Icon = defineComponent({
    name,
    inheritAttrs: false,
    props: {
      size: { type: [String, Number], default: 24 },
      strokeWidth: { type: [String, Number], default: 1.5 },
      absoluteStrokeWidth: { type: Boolean, default: false },
    },
    setup(props, { attrs, slots }) {
      return () => {
        const width = props.absoluteStrokeWidth
          ? (Number(props.strokeWidth) * 24) / Number(props.size)
          : props.strokeWidth;
        return h(
          "svg",
          {
            xmlns: "http://www.w3.org/2000/svg",
            width: props.size,
            height: props.size,
            viewBox: "0 0 24 24",
            fill: "none",
            stroke: "currentColor",
            "stroke-width": width,
            "stroke-linecap": "round",
            "stroke-linejoin": "round",
            "aria-hidden":
              attrs["aria-label"] || attrs["aria-labelledby"]
                ? undefined
                : true,
            "data-icon-provider": "hugeicons",
            "data-icon-name": name,
            ...attrs,
          },
          [
            ...icon.map(([tag, attributes], index) =>
              h(tag, {
                ...Object.fromEntries(
                  Object.entries(attributes).map(([key, value]) => [
                    key.replace(
                      /[A-Z]/g,
                      (letter) => `-${letter.toLowerCase()}`
                    ),
                    value,
                  ])
                ),
                key: attributes.key ?? index,
                stroke:
                  attributes.stroke === "currentColor"
                    ? attrs.stroke ?? attributes.stroke
                    : attributes.stroke,
                "stroke-width": width,
              })
            ),
            slots.default?.(),
          ]
        );
      };
    },
  });
  // Remote view builders strip comments; keep the upstream notice with the component.
  return Object.assign(Icon, { license: hugeiconsLicense });
}

export type RoundedIcon = ReturnType<typeof createRoundedIcon>;
