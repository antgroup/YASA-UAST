import ast
import argparse
import json
import os
import re
import sys
import warnings
import time
import multiprocessing
from concurrent.futures import ProcessPoolExecutor, as_completed
import uast.asttype as UNode
from uast.visitor import UASTTransformer

LANGUAGE = "python"
VERSION = "3.13"

warnings.simplefilter("ignore", category=SyntaxWarning)

def format_time(time_seconds, always_ms=False):
    """Format time in milliseconds or seconds
    
    Args:
        time_seconds: Time in seconds
        always_ms: If True, always format as milliseconds. If False, use seconds when >= 1.0
    
    Returns:
        str: Formatted time string (e.g., "15ms" or "1.23s")
    """
    if always_ms or time_seconds < 1.0:
        return f"{time_seconds*1000:.0f}ms"
    return f"{time_seconds:.2f}s"

def _parse_file_worker(args):
    """Worker function for parallel file parsing
    
    Args:
        args: tuple of (filepath, target_file)
    
    Returns:
        tuple: (filepath, elapsed_time, success, error_msg)
    
    Note: This function must be importable at module level for multiprocessing
    to work correctly in frozen (PyInstaller) environments.
    """
    filepath, target_file = args
    start_time = time.time()
    success, error_msg = parse_single_file(filepath, target_file, verbose=True)  # 并行模式下设置为 verbose，不输出错误信息，由主进程统一输出
    elapsed_time = time.time() - start_time
    return (filepath, elapsed_time, success, error_msg)

def iter_project_files(root_dir, exclude_dirs=()):
    """Yield Python inputs using the same directory pruning for preview and parsing."""
    excluded = {'.venv', 'vendor', 'node_modules', 'site-packages', *exclude_dirs}
    for root, dirs, files in os.walk(root_dir):
        dirs[:] = [name for name in dirs if name not in excluded]
        for name in files:
            if name.endswith('.py'):
                yield os.path.join(root, name)


def parse_project(dir, output_path, verbose=False, parallel=1, exclude_dirs=()):
    """ 解析project，主要用于 UAST 单独测试
    Args:
        dir: 根目录路径
        output_path: 输出结果路径
        verbose: 是否显示详细进度信息
        parallel: 并行处理数量，1 表示串行，>1 表示并行
        exclude_dirs: 额外跳过的目录名
    """
    # 先收集所有需要处理的文件
    files_to_process = []
    for filepath in iter_project_files(dir, exclude_dirs):
        relativepath = os.path.relpath(filepath, start=dir)
        target_file = os.path.join(output_path, relativepath).replace(".py", ".json")
        os.makedirs(os.path.dirname(target_file), exist_ok=True)
        files_to_process.append((filepath, target_file))

    total_files = len(files_to_process)
    
    if total_files == 0:
        if verbose:
            print("No Python files found to process.")
        return
    
    # 记录总开始时间
    total_start_time = time.time()
    failed_count = 0
    
    # 统一使用并行处理（parallel=1 时相当于串行）
    max_workers = min(parallel, multiprocessing.cpu_count(), total_files)
    if verbose:
        print(f"Processing {total_files} files with {max_workers} workers...")
    
    with ProcessPoolExecutor(max_workers=max_workers) as executor:
        # 提交所有任务
        future_to_file = {
            executor.submit(_parse_file_worker, (filepath, target_file)): filepath
            for filepath, target_file in files_to_process
        }
        
        # 处理完成的任务
        completed_count = 0
        try:
            for future in as_completed(future_to_file):
                filepath = future_to_file[future]
                try:
                    result_filepath, elapsed_time, success, error_msg = future.result()
                    completed_count += 1
                    if not success:
                        failed_count += 1
                    
                    if verbose:
                        time_str = format_time(elapsed_time, always_ms=True)
                        status = "Completed" if success else "Failed"
                        msg = f"{status} {result_filepath} ({completed_count}/{total_files}) [elapsed: {time_str}]"
                        if not success:
                            msg += f" - {error_msg}"
                        print(msg)
                    elif not success:
                        print(f"Error processing {result_filepath}: {error_msg}")
                except Exception as exc:
                    completed_count += 1
                    failed_count += 1
                    error_msg = str(exc)
                    if verbose:
                        print(f"File {filepath} generated an exception: {error_msg}")
                    else:
                        print(f"Error processing {filepath}: {error_msg}")
        except KeyboardInterrupt:
            # 处理用户中断，优雅关闭
            if verbose:
                print(f"\nInterrupted by user. Shutting down workers...")
            executor.shutdown(wait=False, cancel_futures=True)
            raise
    
    # 计算总耗时
    total_elapsed_time = time.time() - total_start_time
    total_time_str = format_time(total_elapsed_time)
    success_count = total_files - failed_count
    print(f"Processed {total_files} files. Success: {success_count}, Failed: {failed_count}, Total elapsed: {total_time_str}")

# async/await 在 Python 3.5-3.6 是 soft keyword，3.7+ 变为 hard keyword。
# 旧代码将其作为普通标识符使用时（如 from xxx import async），ast.parse() 会报 SyntaxError。
# 此处在首次解析失败后，替换这些标识符重试，避免整个文件被跳过。
_COMPAT_PLACEHOLDER = {'async': '__compat_async__', 'await': '__compat_await__'}
_COMPAT_PATTERN = re.compile(r'\b(async|await)\b')
# 合法 async 语法（async def/for/with）替换后需要恢复
_ASYNC_RESTORE = re.compile(r'\b__compat_async__(\s+)(def|for|with)\b')

def _try_compat_parse(file_content, filename):
    """替换 async/await 标识符后重试 ast.parse()，返回 (ast, modified_content) 或抛异常"""
    modified = _COMPAT_PATTERN.sub(lambda m: _COMPAT_PLACEHOLDER[m.group(1)], file_content)
    modified = _ASYNC_RESTORE.sub(lambda m: f'async{m.group(1)}{m.group(2)}', modified)
    if modified == file_content:
        raise SyntaxError("no async/await identifiers to replace")
    return ast.parse(modified, filename=filename)


def parse_single_file(file, output_path, verbose=False):
    """ 解析单文件，主要用于YASA调用或者单文件 UAST 测试
    Args:
        file: 文件路径
        output_path: 输出结果路径
        verbose: 是否显示详细进度信息（verbose模式下不输出错误信息，由调用者统一输出）
    
    Returns:
        tuple: (success: bool, error_msg: str or None)
    """
    try:
        with open(file, 'r', encoding='utf-8') as f:
            try:
                file_content = f.read()
                file_ast = ast.parse(file_content, filename=file)
                file_ast.sourcefile = file
                uastnode = UASTTransformer().visit(file_ast)
                compile_unit = UASTTransformer().packPos(
                    file_ast,
                    UNode.CompileUnit(
                        UNode.SourceLocation(),
                        UNode.Meta(),
                        body=uastnode,
                        language=LANGUAGE,
                        uri=None,
                        version=None,
                        languageVersion=VERSION,
                    ),
                )
                compile_unit.loc.sourcefile = file
                with open(output_path, mode='w', encoding='utf-8') as f:
                    f.write(compile_unit.to_json(indent=None))
                return (True, None)
            except SyntaxError as e:
                # 兼容重试：旧版 Python 代码可能将 async/await 作为标识符
                try:
                    file_ast = _try_compat_parse(file_content, file)
                    file_ast.sourcefile = file
                    uastnode = UASTTransformer().visit(file_ast)
                    compile_unit = UASTTransformer().packPos(
                        file_ast,
                        UNode.CompileUnit(
                            UNode.SourceLocation(),
                            UNode.Meta(),
                            body=uastnode,
                            language=LANGUAGE,
                            uri=None,
                            version=None,
                            languageVersion=VERSION,
                        ),
                    )
                    compile_unit.loc.sourcefile = file
                    with open(output_path, mode='w', encoding='utf-8') as f:
                        f.write(compile_unit.to_json(indent=None))
                    if not verbose:
                        print(f"Compat retry succeeded for {file} (async/await as identifier)")
                    return (True, None)
                except SyntaxError:
                    pass
                error_msg = f"Syntax error in file {file}: {e}"
                if not verbose:
                    print(error_msg)
                with open(output_path, mode='w', encoding='utf-8') as f:
                    f.write(error_msg)
                return (False, error_msg)
            except Exception as e:
                error_msg = f"Error processing file {file}: {e}"
                if not verbose:
                    print(error_msg)
                with open(output_path, mode='w', encoding='utf-8') as f:
                    f.write(error_msg)
                return (False, error_msg)
    except UnicodeDecodeError as e:
        error_msg = f"UnicodeDecodeError in file {file}: {e}"
        if not verbose:
            print(error_msg)
        with open(output_path, mode='w', encoding='utf-8') as f:
            f.write(error_msg)
        return (False, error_msg)
    except Exception as e:
        error_msg = f"Unexpected error processing file {file}: {e}"
        if not verbose:
            print(error_msg)
        try:
            with open(output_path, mode='w', encoding='utf-8') as f:
                f.write(error_msg)
        except (OSError, IOError) as e:
            # 无法写入文件时，至少记录错误（静默失败以避免重复错误信息）
            pass
        return (False, error_msg)

def main():
    parser = argparse.ArgumentParser(description='Parse Python files to generate UAST.')
    # rootDir 参数，用于指定目录或文件路径
    parser.add_argument('--rootDir', type=str,
                        help='The root directory or single file path of the Python project')
    # 兼容旧版本参数 --singleFileParse=True 或 --singleFileParse=False 以及新版参数 --singleFileParse
    def str_to_bool(v):
        if isinstance(v, bool):
            return v
        if not v or not isinstance(v, str):
            raise argparse.ArgumentTypeError(f'Boolean value expected, got: {v}')
        v_lower = v.lower().strip()
        if v_lower in ('yes', 'true', 't', 'y', '1'):
            return True
        elif v_lower in ('no', 'false', 'f', 'n', '0'):
            return False
        else:
            raise argparse.ArgumentTypeError(f'Boolean value expected, got: {v}')
    
    parser.add_argument('--singleFileParse', nargs='?', const=True, type=str_to_bool, default=False,
                        help='Parse a single file (default: False, use --singleFileParse or --singleFileParse=True for True)')

    # output 参数，指定输出路径
    parser.add_argument('--output', type=str,
                        help='The output file path to save the UAST')
    # verbose 参数，显示详细进度信息
    parser.add_argument('-v', '--verbose', action='store_true',
                        help='Show detailed progress information for each file being processed')
    
    # parallel 参数，并行处理数量
    parser.add_argument('-j', '--parallel', type=int, default=1,
                        help='Number of parallel workers for processing files (default: 1)')
    
    parser.add_argument('--exclude-dir', action='append', default=[], metavar='NAME',
                        help='Skip an exact directory name at any depth (repeatable, project mode)')
    parser.add_argument('--list-files', action='store_true',
                        help='Print selected project paths as JSON without parsing or writing files')
    args = parser.parse_args()
    if args.singleFileParse and (args.list_files or args.exclude_dir):
        parser.error('--list-files and --exclude-dir require project mode')
    for name in args.exclude_dir:
        if name in ('', '.', '..') or '/' in name or '\\' in name:
            parser.error('--exclude-dir expects a directory name, not a path')
    if args.list_files or args.exclude_dir:
        if not args.rootDir or not os.path.isdir(args.rootDir):
            parser.error('project selection requires a directory for --rootDir')
        if args.list_files:
            paths = (os.path.relpath(file, args.rootDir).replace(os.sep, '/')
                     for file in iter_project_files(args.rootDir, args.exclude_dir))
            print(json.dumps(sorted(paths)))
            return
        if not args.output:
            parser.error('--output is required when parsing a project')

    root_dir = args.rootDir
    single_file_parse = args.singleFileParse
    output_path = args.output
    verbose = args.verbose
    parallel = args.parallel
    
    # 验证 parallel 参数
    if parallel < 1:
        raise ValueError(f"Error: --parallel must be >= 1, got {parallel}")
    
    try:
        # 根据 singleFileParse 参数决定调用哪个函数
        if single_file_parse:
            # 单文件处理，验证是否为有效文件路径
            if os.path.isfile(root_dir):
                if verbose:
                    print(f"Analyzing {root_dir} (1/1)")
                start_time = time.time()
                file_success, error_msg = parse_single_file(root_dir, output_path, verbose=verbose)
                elapsed_time = time.time() - start_time
                if verbose:
                    time_str = format_time(elapsed_time, always_ms=True)
                    status = "Completed" if file_success else "Failed"
                    msg = f"{status} {root_dir} (1/1) [elapsed: {time_str}]"
                    if not file_success:
                        msg += f" - {error_msg}"
                    print(msg)
                # 非 verbose 模式下，parse_single_file 已经打印了错误信息
            else:
                raise ValueError(f"Error: {root_dir} is not a valid file path.")
        else:
            # 项目文件夹处理，验证是否为有效目录路径
            if os.path.isdir(root_dir):
                parse_project(root_dir, output_path, verbose=verbose, parallel=parallel,
                              exclude_dirs=args.exclude_dir)
            else:
                raise ValueError(f"Error: {root_dir} is not a valid directory path.")
    except Exception as e:
        print(f"An error occurred: {e}")


if __name__ == "__main__":
    # PyInstaller support: Fix multiprocessing in frozen environments
    if getattr(sys, 'frozen', False):
        multiprocessing.freeze_support()
        try:
            multiprocessing.set_start_method('spawn', force=True)
        except (RuntimeError, ValueError):
            # Start method already set, ignore
            pass
   
    main()


# ./dist/builder --rootDir="/Users/ariel/code/language-maturity-benchmark/xast-python/benchmark-python/case" --singleFileParse=False --output="/Users/ariel/code/uast/UAST4Python/output"
# pyinstaller --onefile --paths .venv/lib/python3.13/site-packages ./uast/builder.py
