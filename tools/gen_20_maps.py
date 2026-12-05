#!/usr/bin/env python3
"""
Công cụ tổng hợp sinh, nâng cấp và kiểm chuẩn bản đồ cho AHIHI CS 0.12.
Chạy pipeline thiết kế chiến thuật (map_overhaul.py) + đánh giá 100 điểm (evaluate_maps.mjs).
"""
import os
import subprocess
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))


def main():
    print('[gen_20_maps] Đang chạy map_overhaul.py (4 flagship maps + Map Pack SDK)...')
    subprocess.check_call([sys.executable, os.path.join(ROOT, 'tools', 'map_overhaul.py')])
    print('[gen_20_maps] Đang cập nhật catalog.json...')
    subprocess.check_call(['node', os.path.join(ROOT, 'client', 'tools', 'build-catalog.js')])
    print('[gen_20_maps] Đang chạy evaluate_maps.mjs...')
    subprocess.check_call(['node', os.path.join(ROOT, 'tools', 'evaluate_maps.mjs')])


if __name__ == '__main__':
    main()
