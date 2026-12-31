package uast

type TypeParameter struct {
	Id     *Identifier `json:"id"`
	Bounds []Type      `json:"bounds"`
}

type Meta struct {
	TypeParameters []TypeParameter `json:"typeParameters,omitempty"`
	GoConstraint   string          `json:"goConstraint,omitempty"`

	Type            Type   `json:"type,omitempty"`
	Async           bool   `json:"async,omitempty"`
	Defer           bool   `json:"defer,omitempty"`
	ParameterKind   string `json:"parameterKind,omitempty"`
	ReceiveCls      string `json:"ReceiveCls"`
	IsInterface     bool   `json:"isInterface,omitempty"`
	IsDefaultImport bool   `json:"isDefaultImport,omitempty"`
}
