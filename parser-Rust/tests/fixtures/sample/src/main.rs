fn build_message(input: &str) -> String {
    format!("sh -c {}", input)
}

fn main() {
    let input = std::env::args().nth(1).unwrap_or_default();
    let cmd = format!("sh -c {}", input);
    let output = std::process::Command::new("sh")
        .arg("-c")
        .arg(cmd)
        .output();
    let template = format!("{input}");
    println!("{}", build_message("ok"));
    println!("{} {}", output, template);
}
