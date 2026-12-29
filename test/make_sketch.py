#!/usr/bin/env python3
"""Generate a small synthetic .sketch archive for parser tests."""
import base64
import json
import os
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'sample.sketch')

PNG_1PX = base64.b64decode(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
)

def color(r, g, b, a=1):
    return {'_class': 'color', 'red': r, 'green': g, 'blue': b, 'alpha': a}

artboard = {
    '_class': 'artboard',
    'do_objectID': 'AB-1',
    'name': 'Home',
    'frame': {'x': 0, 'y': 0, 'width': 320, 'height': 480},
    'rotation': 0,
    'isVisible': True,
    'hasBackgroundColor': True,
    'backgroundColor': color(0.98, 0.98, 0.99),
    'exportOptions': {'exportFormats': []},
    'layers': [
        {
            '_class': 'shapeGroup',
            'name': 'Card',
            'frame': {'x': 20, 'y': 20, 'width': 200, 'height': 100},
            'rotation': 0,
            'isVisible': True,
            'style': {
                'fills': [{'isEnabled': True, 'fillType': 0, 'color': color(0.1, 0.2, 0.3, 1)}],
                'borders': [{'isEnabled': True, 'thickness': 1, 'position': 1, 'color': color(1, 1, 1, 0.2)}],
                'shadows': [{'isEnabled': True, 'x': 0, 'y': 4, 'blur': 8, 'spread': 0, 'color': color(0, 0, 0, 0.25)}],
                'contextSettings': {'opacity': 0.9},
            },
            'layers': [{
                '_class': 'rectangle',
                'frame': {'x': 0, 'y': 0, 'width': 200, 'height': 100},
                'fixedRadius': 12,
                'points': [
                    {'point': '{0, 0}', 'cornerRadius': 12},
                    {'point': '{1, 0}', 'cornerRadius': 12},
                    {'point': '{1, 1}', 'cornerRadius': 12},
                    {'point': '{0, 1}', 'cornerRadius': 12},
                ],
            }],
        },
        {
            '_class': 'shapeGroup',
            'name': 'Dot',
            'frame': {'x': 20, 'y': 140, 'width': 40, 'height': 40},
            'rotation': 0,
            'isVisible': True,
            'style': {'fills': [{'isEnabled': True, 'fillType': 0, 'color': color(0, 0.7, 0.9, 1)}]},
            'layers': [{'_class': 'oval', 'frame': {'x': 0, 'y': 0, 'width': 40, 'height': 40}}],
        },
        {
            '_class': 'text',
            'name': 'Title',
            'frame': {'x': 20, 'y': 200, 'width': 200, 'height': 24},
            'rotation': 0,
            'isVisible': True,
            'attributedString': {
                'string': 'Hello 世界',
                'attributes': [{
                    'location': 0, 'length': 8,
                    'attributes': {
                        'MSAttributedStringFontAttribute': {'_class': 'fontDescriptor', 'attributes': {'name': 'PingFangSC-Semibold', 'size': 18}},
                        'MSAttributedStringColorAttribute': color(0.1, 0.1, 0.12, 1),
                        'paragraphStyle': {'alignment': 0, 'maximumLineHeight': 24, 'minimumLineHeight': 24},
                    },
                }],
            },
            'style': {'textStyle': {'encodedAttributes': {}}},
        },
        {
            '_class': 'shapeGroup',
            'name': 'Triangle',
            'frame': {'x': 240, 'y': 20, 'width': 60, 'height': 50},
            'rotation': 0,
            'isVisible': True,
            'style': {'fills': [{'isEnabled': True, 'fillType': 0, 'color': color(0.13, 0.83, 0.93, 1)}]},
            'layers': [{
                '_class': 'shapePath',
                'frame': {'x': 0, 'y': 0, 'width': 60, 'height': 50},
                'isClosed': True,
                'points': [{'point': '{0.5, 0}'}, {'point': '{1, 1}'}, {'point': '{0, 1}'}],
            }],
        },
        {
            '_class': 'group',
            'name': 'Footer',
            'frame': {'x': 20, 'y': 400, 'width': 280, 'height': 40},
            'rotation': 0,
            'isVisible': True,
            'layers': [{
                '_class': 'rectangle',
                'name': 'Divider',
                'frame': {'x': 0, 'y': 0, 'width': 280, 'height': 1},
                'rotation': 0,
                'isVisible': True,
                'style': {'fills': [{'isEnabled': True, 'fillType': 0, 'color': color(0, 0, 0, 0.1)}]},
                'exportOptions': {'exportFormats': [{'fileFormat': 'png', 'scale': 2}]},
            }],
        },
        {
            '_class': 'bitmap',
            'name': 'Logo',
            'frame': {'x': 20, 'y': 300, 'width': 32, 'height': 32},
            'rotation': 0,
            'isVisible': True,
            'image': {'_ref': 'img1.png'},
        },
        {
            '_class': 'shapeGroup',
            'name': 'GradientTile',
            'frame': {'x': 240, 'y': 140, 'width': 60, 'height': 60},
            'style': {
                'fills': [{
                    'isEnabled': True, 'fillType': 1,
                    'gradient': {
                        'gradientType': 0,
                        'from': '{0, 0}', 'to': '{1, 1}',
                        'stops': [
                            {'position': 0, 'color': color(1, 0, 0.4, 1)},
                            {'position': 1, 'color': color(0, 0.4, 1, 1)},
                        ],
                    },
                }],
            },
            'layers': [{
                '_class': 'rectangle',
                'frame': {'x': 0, 'y': 0, 'width': 60, 'height': 60},
                'fixedRadius': 6,
                'points': [],
            }],
        },
    ],
}

page = {'_class': 'page', 'name': 'Page 1', 'do_objectID': 'P1', 'layers': [artboard]}
document = {'_class': 'document', 'do_objectID': 'D1', 'pages': [{'_ref': 'pages/page1'}], 'currentPageIndex': 0}
meta = {'app': 'com.bohemiancoding.sketch3', 'version': 70}

with zipfile.ZipFile(OUT, 'w', zipfile.ZIP_DEFLATED) as z:
    z.writestr('document.json', json.dumps(document))
    z.writestr('meta.json', json.dumps(meta))
    z.writestr('pages/page1.json', json.dumps(page))
    z.writestr('images/img1.png', PNG_1PX)

print('wrote', OUT, os.path.getsize(OUT), 'bytes')
