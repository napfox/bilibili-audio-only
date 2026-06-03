"""
生成扩展所需的 PNG 图标
运行此脚本自动生成所有图标文件
"""

import struct
import zlib
import os


def create_png(width, height, pixels):
    """创建 PNG 文件，pixels 为 RGBA 字节列表"""
    def chunk(chunk_type, data):
        c = chunk_type + data
        crc = struct.pack(">I", zlib.crc32(c) & 0xFFFFFFFF)
        return struct.pack(">I", len(data)) + c + crc

    # PNG 签名
    signature = b'\x89PNG\r\n\x1a\n'

    # IHDR
    ihdr_data = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    ihdr = chunk(b'IHDR', ihdr_data)

    # IDAT: 像素数据
    raw = b''
    for y in range(height):
        raw += b'\x00'  # 滤镜：无
        for x in range(width):
            i = (y * width + x) * 4
            raw += bytes(pixels[i:i + 4])

    compressed = zlib.compress(raw)
    idat = chunk(b'IDAT', compressed)

    # IEND
    iend = chunk(b'IEND', b'')

    return signature + ihdr + idat + iend


def draw_circle(pixels, w, h, cx, cy, r, color):
    """在像素数组中画圆"""
    for y in range(h):
        for x in range(w):
            dx, dy = x - cx, y - cy
            if dx * dx + dy * dy <= r * r:
                i = (y * w + x) * 4
                alpha = color[3]
                # 抗锯齿边缘
                dist = (dx * dx + dy * dy) ** 0.5
                if dist > r - 1:
                    alpha = int(color[3] * max(0, r - dist))
                pixels[i] = color[0]
                pixels[i + 1] = color[1]
                pixels[i + 2] = color[2]
                pixels[i + 3] = min(255, alpha)


def draw_speaker(pixels, w, h, color):
    """绘制扬声器图标"""
    cx, cy = w // 2, h // 2
    sz = w // 3  # 尺寸因子

    # 扬声器主体（梯形变矩形）
    bx, by = cx - sz, cy - sz // 2
    bw, bh = sz // 2, sz
    for y in range(max(0, by), min(h, by + bh)):
        for x in range(max(0, bx), min(w, bx + bw)):
            # 左边窄右边宽的梯形
            rel_x = (x - bx) / bw
            narrow = int(bh * (1 - rel_x * 0.3))
            y_center = by + bh // 2
            if abs(y - y_center) < narrow // 2:
                i = (y * w + x) * 4
                pixels[i] = color[0]
                pixels[i + 1] = color[1]
                pixels[i + 2] = color[2]
                pixels[i + 3] = color[3]

    # 声音波纹（弧形）
    wave_cx = bx + bw + sz // 3
    for wave in range(3):
        r = sz // 3 + wave * sz // 4
        for y in range(h):
            for x in range(w):
                dx, dy = x - wave_cx, y - cy
                dist = (dx * dx + dy * dy) ** 0.5
                thickness = sz // 8
                if abs(dist - r) < thickness // 2 and x > wave_cx:
                    i = (y * w + x) * 4
                    pixels[i] = color[0]
                    pixels[i + 1] = color[1]
                    pixels[i + 2] = color[2]
                    pixels[i + 3] = color[3]


def create_icon(size, on_state=False):
    """创建指定尺寸的图标"""
    pixels = [0] * (size * size * 4)

    # 背景：圆角矩形（用圆形近似）
    bg_color = (35, 134, 54, 255) if on_state else (100, 110, 130, 255)
    draw_circle(pixels, size, size, size // 2, size // 2, size // 2 - 2, bg_color)

    # 扬声器图标（白色）
    speaker_color = (255, 255, 255, 255)
    draw_speaker(pixels, size, size, speaker_color)

    return pixels


def main():
    script_dir = os.path.dirname(os.path.abspath(__file__))
    icons_dir = os.path.join(script_dir, 'icons')
    os.makedirs(icons_dir, exist_ok=True)

    sizes = [16, 48, 128]

    for size in sizes:
        # 默认图标（灰色）
        pixels = create_icon(size, on_state=False)
        png_data = create_png(size, size, pixels)
        path = os.path.join(icons_dir, f'icon{size}.png')
        with open(path, 'wb') as f:
            f.write(png_data)
        print(f'  Created: {path} ({len(png_data)} bytes)')

        # 开启状态图标（绿色）
        pixels_on = create_icon(size, on_state=True)
        png_data_on = create_png(size, size, pixels_on)
        path_on = os.path.join(icons_dir, f'icon{size}_on.png')
        with open(path_on, 'wb') as f:
            f.write(png_data_on)
        print(f'  Created: {path_on} ({len(png_data_on)} bytes)')

    print(f'\n  All {len(sizes) * 2} icons generated in: {icons_dir}')


if __name__ == '__main__':
    main()
