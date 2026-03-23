"""
服务启动脚本
用法：
    启动服务: python run.py
    停止服务: python run.py stop
"""
import sys
import os
import signal
import subprocess

PID_FILE = "server.pid"

def start():
    """启动服务"""
    if os.path.exists(PID_FILE):
        with open(PID_FILE, "r") as f:
            old_pid = f.read().strip()
        print(f"警告: 发现旧的PID文件 (PID={old_pid})，尝试清理...")
        stop()
    
    print("正在启动服务...")
    import uvicorn
    
    # 保存当前进程PID
    with open(PID_FILE, "w") as f:
        f.write(str(os.getpid()))
    
    try:
        uvicorn.run("main:app", host="0.0.0.0", port=8001, reload=True)
    finally:
        # 服务停止时清理PID文件
        if os.path.exists(PID_FILE):
            os.remove(PID_FILE)

def stop():
    """停止服务"""
    if not os.path.exists(PID_FILE):
        print("服务未运行 (PID文件不存在)")
        return
    
    with open(PID_FILE, "r") as f:
        pid = int(f.read().strip())
    
    print(f"正在停止服务 (PID={pid})...")
    try:
        if sys.platform == "win32":
            # Windows: 使用 taskkill 杀掉进程树
            subprocess.run(["taskkill", "/F", "/T", "/PID", str(pid)], 
                         capture_output=True)
        else:
            # Linux/Mac: 发送 SIGTERM
            os.kill(pid, signal.SIGTERM)
        print("服务已停止")
    except ProcessLookupError:
        print("进程不存在，可能已经停止")
    except Exception as e:
        print(f"停止失败: {e}")
    finally:
        if os.path.exists(PID_FILE):
            os.remove(PID_FILE)

def status():
    """检查服务状态"""
    if not os.path.exists(PID_FILE):
        print("服务未运行")
        return
    
    with open(PID_FILE, "r") as f:
        pid = f.read().strip()
    
    # 检查进程是否存在
    if sys.platform == "win32":
        result = subprocess.run(["tasklist", "/FI", f"PID eq {pid}"], 
                               capture_output=True, text=True)
        if pid in result.stdout:
            print(f"服务运行中 (PID={pid})")
        else:
            print("服务未运行 (进程不存在)")
            os.remove(PID_FILE)
    else:
        try:
            os.kill(int(pid), 0)
            print(f"服务运行中 (PID={pid})")
        except ProcessLookupError:
            print("服务未运行 (进程不存在)")
            os.remove(PID_FILE)

if __name__ == "__main__":
    os.chdir(os.path.dirname(os.path.abspath(__file__)))
    
    if len(sys.argv) > 1:
        cmd = sys.argv[1].lower()
        if cmd == "stop":
            stop()
        elif cmd == "status":
            status()
        elif cmd == "start":
            start()
        else:
            print(f"未知命令: {cmd}")
            print("用法: python run.py [start|stop|status]")
    else:
        start()
