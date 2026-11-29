"""Cấu hình chung cho pytest: chạy từ thư mục ai-service để import module và đọc models/ như khi chạy uvicorn."""
import os
import sys

AI_SERVICE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, AI_SERVICE_DIR)
os.chdir(AI_SERVICE_DIR)
