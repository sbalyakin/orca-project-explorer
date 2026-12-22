import unittest
from xml.parsers.expat import ExpatError

from build import to_svg


class ToSvgTest(unittest.TestCase):
    def test_monochrome_string_takes_colour(self):
        svg = to_svg("""<svg viewBox="0 0 1 1"><path fill={monochrome ? 'currentColor' : '#D97757'} /></svg>""")
        self.assertEqual(svg, '<svg viewBox="0 0 1 1"><path fill="#D97757" /></svg>')

    def test_monochrome_template_takes_gradient(self):
        svg = to_svg("""<svg viewBox="0 0 1 1"><path fill={monochrome ? 'currentColor' : `url(#${gradientId})`} /></svg>""")
        self.assertEqual(svg, '<svg viewBox="0 0 1 1"><path fill="url(#omp-gradient)" /></svg>')

    def test_monochrome_child_block_is_unwrapped(self):
        svg = to_svg("""<svg viewBox="0 0 1 1">
      {monochrome ? null : (
        <defs>
          <linearGradient id={gradientId}>
            <stop stopColor="oklch(0.7 0.24 340)" />
          </linearGradient>
        </defs>
      )}
    </svg>""")
        self.assertEqual(
            svg,
            '<svg viewBox="0 0 1 1"><defs><linearGradient id="omp-gradient">'
            '<stop stop-color="oklch(0.7 0.24 340)" /></linearGradient></defs></svg>',
        )

    def test_unknown_attribute_conditional_fails(self):
        with self.assertRaises(ExpatError):
            to_svg("""<svg viewBox="0 0 1 1"><path fill={other ? 'a' : 'b'} /></svg>""")

    def test_unknown_child_block_fails(self):
        # Well-formed XML (the braces are text), so only the leftover-JSX check stops it.
        with self.assertRaisesRegex(SystemExit, "JSX left in SVG"):
            to_svg("""<svg viewBox="0 0 1 1">{other ? null : (<defs />)}</svg>""")

    def test_monochrome_string_as_text_fails(self):
        with self.assertRaisesRegex(SystemExit, "JSX left in SVG"):
            to_svg("""<svg viewBox="0 0 1 1"><text>{monochrome ? 'A' : 'B'}</text></svg>""")

    def test_monochrome_template_as_text_fails(self):
        with self.assertRaisesRegex(SystemExit, "JSX left in SVG"):
            to_svg("""<svg viewBox="0 0 1 1"><text>{monochrome ? 'A' : `url(#${gradientId})`}</text></svg>""")


if __name__ == "__main__":
    unittest.main()
