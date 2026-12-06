"""Minimal mxGraph (draw.io) builder. Guarantees unique ids and valid XML."""
from xml.sax.saxutils import escape, quoteattr

BLUE   = "fillColor=#dae8fc;strokeColor=#6c8ebf;"
GREEN  = "fillColor=#d5e8d4;strokeColor=#82b366;"
ORANGE = "fillColor=#ffe6cc;strokeColor=#d79b00;"
RED    = "fillColor=#f8cecc;strokeColor=#b85450;"
GREY   = "fillColor=#f5f5f5;strokeColor=#999999;"
PURPLE = "fillColor=#e1d5e7;strokeColor=#9673a6;"
YELLOW = "fillColor=#fff2cc;strokeColor=#d6b656;"
WHITE  = "fillColor=#ffffff;strokeColor=#666666;"

BOX   = "rounded=1;whiteSpace=wrap;html=1;arcSize=8;align=center;verticalAlign=middle;fontSize=11;"
SHARP = "rounded=0;whiteSpace=wrap;html=1;align=center;verticalAlign=middle;fontSize=11;"
STATE = "rounded=1;whiteSpace=wrap;html=1;arcSize=40;strokeWidth=2;align=center;fontSize=12;fontStyle=1;"
DEC   = "rhombus;whiteSpace=wrap;html=1;align=center;fontSize=10;"
STORE = "shape=cylinder3;boundedLbl=1;backgroundOutline=1;size=12;whiteSpace=wrap;html=1;fontSize=11;"
NOTE  = ("shape=note;whiteSpace=wrap;html=1;size=14;verticalAlign=top;align=left;"
         "fontSize=10;spacingLeft=6;spacingTop=2;")
TITLE = "text;html=1;align=left;verticalAlign=middle;fontSize=16;fontStyle=1;"
SUB   = "text;html=1;align=left;verticalAlign=top;fontSize=11;fontColor=#555555;"
LANE  = ("swimlane;html=1;startSize=26;horizontal=1;fontSize=11;fontStyle=1;"
         "swimlaneFillColor=none;strokeColor=#b0b0b0;dashed=1;fillColor=none;align=left;"
         "spacingLeft=8;")

E      = "edgeStyle=orthogonalEdgeStyle;rounded=1;html=1;endArrow=block;endFill=1;strokeWidth=1.4;fontSize=10;"
E_DASH = E + "dashed=1;strokeColor=#999999;"
E_RED  = E + "strokeColor=#b85450;strokeWidth=1.6;"
E_GRN  = E + "strokeColor=#82b366;strokeWidth=1.6;"
E_STR  = "edgeStyle=none;rounded=0;html=1;endArrow=block;endFill=1;strokeWidth=1.4;fontSize=10;"


class Page:
    def __init__(self, name, w=1169, h=826):
        self.name, self.w, self.h = name, w, h
        self.cells, self._n = [], 0

    def _id(self, prefix="c"):
        self._n += 1
        return f"{self.name[:3].lower().replace(' ','')}{prefix}{self._n}"

    def node(self, label, x, y, w=200, h=50, style=BOX + WHITE, parent="1", nid=None):
        nid = nid or self._id("n")
        self.cells.append(
            f'<mxCell id={quoteattr(nid)} value={quoteattr(label)} style={quoteattr(style)} '
            f'vertex="1" parent={quoteattr(parent)}>'
            f'<mxGeometry x="{x}" y="{y}" width="{w}" height="{h}" as="geometry"/></mxCell>'
        )
        return nid

    def lane(self, label, x, y, w, h, style=LANE):
        return self.node(label, x, y, w, h, style)

    def text(self, label, x, y, w=600, h=24, style=TITLE):
        return self.node(label, x, y, w, h, style)

    def edge(self, src, tgt, label="", style=E, exit_=None, entry=None, points=None):
        st = style
        if exit_:
            st += f"exitX={exit_[0]};exitY={exit_[1]};exitDx=0;exitDy=0;"
        if entry:
            st += f"entryX={entry[0]};entryY={entry[1]};entryDx=0;entryDy=0;"
        eid = self._id("e")
        geo = '<mxGeometry relative="1" as="geometry">'
        if points:
            geo += "<Array as=\"points\">" + "".join(
                f'<mxPoint x="{px}" y="{py}"/>' for px, py in points
            ) + "</Array>"
        geo += "</mxGeometry>"
        self.cells.append(
            f'<mxCell id={quoteattr(eid)} value={quoteattr(label)} style={quoteattr(st)} '
            f'edge="1" parent="1" source={quoteattr(src)} target={quoteattr(tgt)}>{geo}</mxCell>'
        )
        return eid

    def xml(self, idx):
        body = "".join(self.cells)
        return (
            f'<diagram id="page-{idx}" name={quoteattr(self.name)}>'
            f'<mxGraphModel dx="1422" dy="800" grid="1" gridSize="10" guides="1" tooltips="1" '
            f'connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="{self.w}" '
            f'pageHeight="{self.h}" math="0" shadow="0">'
            f'<root><mxCell id="0"/><mxCell id="1" parent="0"/>{body}</root>'
            f'</mxGraphModel></diagram>'
        )


def write(path, pages):
    out = ('<mxfile host="app.diagrams.net" agent="expo-background-geolocation docs" '
           'version="24.7.17" type="device">')
    out += "".join(p.xml(i + 1) for i, p in enumerate(pages))
    out += "</mxfile>"
    with open(path, "w") as f:
        f.write(out)
    return out
