param(
  [Parameter(Mandatory = $true)][string]$TextFile,
  [Parameter(Mandatory = $true)][string]$OutFile,
  [int]$Rate = 0,
  [string]$Voice = ''
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech

$text = Get-Content -LiteralPath $TextFile -Raw -Encoding UTF8
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer

try {
  $synth.Rate = $Rate
  $synth.Volume = 100
  if ($Voice -ne '') { $synth.SelectVoice($Voice) }
  $synth.SetOutputToWaveFile($OutFile)
  $synth.Speak($text)
}
finally {
  $synth.Dispose()
}
